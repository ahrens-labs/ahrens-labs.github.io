import random
import sys
import time
import threading
import uuid
import atexit
import multiprocessing
from collections import defaultdict
import re
from flask import Flask, request, jsonify
from flask_cors import CORS
from multiprocessing import Pool
import os
import signal
import contextlib
from concurrent.futures import ThreadPoolExecutor
import concurrent.futures
import requests
from functools import lru_cache

# Reduce broken-pipe noise when clients disconnect during long engine responses (reload, tab close).
try:
    signal.signal(signal.SIGPIPE, signal.SIG_IGN)
except (AttributeError, OSError, ValueError):
    pass

# -----------------------------------------------------------------------------
# Performance switches (server-friendly defaults)
# -----------------------------------------------------------------------------
# TRIFANGX_SYNC_MOVE_SINGLE=1 — with only one game, use synchronous /move (200) for lowest latency
# on trusted setups. Default is 202 + thread + /move_result poll so the POST returns immediately
# and reloads during engine think do not leave uWSGI writing a huge body to a closed socket (SIGPIPE).
# TRIFANGX_DISABLE_DEDICATED_WORKERS=1 — disable per-game subprocess workers; all moves serialize
# in-process (for debugging or platforms where fork workers fail).
# Creating a `multiprocessing.Pool` inside each `/move` request is extremely slow
# on hosted platforms (process spawn + pickling), often *slower* than sequential.
# If you move to a dedicated VM with real multi-core CPU, you can flip this on.
ENABLE_MULTIPROCESSING = False

# Bump when HTTP contract changes (pause/resume `/sync`, etc.) so deploys are easy to verify.
TRIFANGX_API_VERSION = '20261215-move-uci-v7'

# Noisy debug prints can dominate runtime on web servers due to log I/O.
DEBUG_LOGS = True
SUPPRESS_ENGINE_STDOUT = os.environ.get('TRIFANGX_ENGINE_STDOUT') != '1'
_DEVNULL = None

# Pre-compile regex for performance
MOVE_CLEAN_REGEX = re.compile(r'[^a-h1-8Ox-]')

# Pre-compute sets for membership checks (much faster than creating sets repeatedly)
WHITE_PIECES = {'P', 'N', 'B', 'R', 'Q'}
BLACK_PIECES = {'p', 'n', 'b', 'r', 'q'}
ALL_PIECES = WHITE_PIECES | BLACK_PIECES
# Frozensets for hot-path piece checks (avoid repeated set creation in loops)
ROOK_QUEEN_B = frozenset({'r', 'q'})
ROOK_QUEEN_W = frozenset({'R', 'Q'})
BISHOP_QUEEN_B = frozenset({'b', 'q'})
BISHOP_QUEEN_W = frozenset({'B', 'Q'})
RQ_OR_EMPTY = frozenset({'0', 'r', 'q', 'R', 'Q'})
BQ_OR_EMPTY = frozenset({'0', 'b', 'q', 'B', 'Q'})
BLACK_BN = frozenset({'b', 'n'})
BLACK_NR = frozenset({'n', 'r'})
WHITE_BN = frozenset({'B', 'N'})
WHITE_NR = frozenset({'N', 'R'})

# Pre-compute board indices (avoid creating lists repeatedly)
BOARD_ROWS = tuple(range(8))
BOARD_COLS = tuple(range(8))
KNIGHT_DELTAS = ((1, 2), (1, -2), (-1, 2), (-1, -2), (2, 1), (2, -1), (-2, 1), (-2, -1))
KING_DELTAS = ((1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1))
ROOK_DELTAS = ((1, 0), (-1, 0), (0, 1), (0, -1))
BISHOP_DELTAS = ((1, 1), (1, -1), (-1, 1), (-1, -1))
QUEEN_DELTAS = ROOK_DELTAS + BISHOP_DELTAS
WHITE_PAWN_CAPTURE_DELTAS = ((1, 1), (1, -1))
BLACK_PAWN_CAPTURE_DELTAS = ((-1, 1), (-1, -1))
# Engine only considers queen and knight promotions (rook/bishop omitted).
WHITE_PROMOTION_PIECES = ('Q', 'N')
BLACK_PROMOTION_PIECES = ('q', 'n')


def _is_white_pawn_promotion_move(from_row, moved_piece, to_row):
    """Promotion only when a pawn reaches rank 8 (row 7): from penultimate rank in one step."""
    return to_row == 7 and from_row == 6 and (moved_piece == 'P')


def _is_black_pawn_promotion_move(from_row, moved_piece, to_row):
    """Promotion only when a pawn reaches rank 1 (row 0): from penultimate rank in one step."""
    return to_row == 0 and from_row == 1 and (moved_piece == 'p')


def _is_promotion_placed_piece(piece, from_row, to_row):
    """True when placing Q/N or q/n after a pawn stepped onto the back rank."""
    if from_row == 6 and to_row == 7 and piece in WHITE_PROMOTION_PIECES:
        return True
    if from_row == 1 and to_row == 0 and piece in BLACK_PROMOTION_PIECES:
        return True
    return False


def _promotion_source_piece(piece, from_row, to_row):
    if _is_white_pawn_promotion_move(from_row, piece, to_row):
        return 'P'
    if _is_black_pawn_promotion_move(from_row, piece, to_row):
        return 'p'
    return piece


def _format_promotion_move(piece, from_row, from_col, to_row, to_col, captured_piece):
    if _is_white_pawn_promotion_move(from_row, piece, to_row):
        prom = piece if piece in WHITE_PROMOTION_PIECES else 'Q'
        prefix = indices_to_pos_col(from_col) + 'x' if captured_piece in BLACK_PIECES else ''
        return prefix + indices_to_pos(to_row, to_col) + '=' + prom
    if _is_black_pawn_promotion_move(from_row, piece, to_row):
        prom = piece if piece in BLACK_PROMOTION_PIECES else 'q'
        prefix = indices_to_pos_col(from_col) + 'x' if captured_piece in WHITE_PIECES else ''
        return prefix + indices_to_pos(to_row, to_col) + '=' + prom.upper()
    return None


def _promotion_piece_tiebreak_rank(piece_symbol):
    """On equal search scores, prefer queen promotion over knight (tuple keys would else pick n<N<q)."""
    if piece_symbol in ('Q', 'q'):
        return 2
    if piece_symbol in ('N', 'n'):
        return 1
    return 0


def _pick_best_move_from_scores(result_scores, pick_lowest_score):
    """Pick the best move key from parallel search scores; queen beats knight when scores tie."""
    if not result_scores:
        return None
    best_score = min(result_scores.values()) if pick_lowest_score else max(result_scores.values())
    tied = [k for k, v in result_scores.items() if v == best_score]
    if len(tied) == 1:
        return tied[0]

    def _tie_key(k):
        rank = 0
        if isinstance(k, tuple) and len(k) == 5:
            rank = _promotion_piece_tiebreak_rank(k[4])
        return (rank, k)

    return max(tied, key=_tie_key)


# Standard exchange values for recapture heuristic (not the internal score() piece weights).
_CAPTURE_MATERIAL = {'p': 1, 'P': 1, 'n': 3, 'N': 3, 'b': 3, 'B': 3, 'r': 5, 'R': 5, 'q': 9, 'Q': 9}


def _destination_square_from_capture_san(san):
    """Destination square of a capture in SAN (e.g. Nxd4 -> d4 indices)."""
    if not san or not isinstance(san, str):
        return None
    s = re.sub(r'[+#].*$', '', str(san).strip())
    if '=' in s:
        s = s.split('=')[0]
    m = re.search(r'x([a-h][1-8])', s, re.IGNORECASE)
    if not m:
        return None
    try:
        return pos_to_indices(m.group(1).lower())
    except (ValueError, IndexError):
        return None


def _apply_recapture_search_adjustment(current_score, to_row, to_col, captured_piece, side_to_move):
    """
    When the opponent's last ply captured on (to_row, to_col), favor recapturing there
  (e.g. ...Nxd4 answered by Qxd4). Adjusts shallow 2-ply scores that undervalue free material.
    """
    global game_moves
    if not game_moves or not captured_piece or captured_piece == '0':
        return current_score
    if side_to_move == 'w':
        if captured_piece not in BLACK_PIECES:
            return current_score
    elif side_to_move == 'b':
        if captured_piece not in WHITE_PIECES:
            return current_score
    else:
        return current_score
    last_sq = _destination_square_from_capture_san(game_moves[-1])
    if last_sq is None or (to_row, to_col) != last_sq:
        return current_score
    gain = _CAPTURE_MATERIAL.get(captured_piece, 0)
    if gain < 1:
        return current_score
    # Tight cap from the moving side's objective (evaluate_black uses score(board, 'b'), white wants low).
    cap = 0.25 - gain * 0.65
    if side_to_move == 'w':
        return min(current_score, cap)
    return max(current_score, -cap)


def _forced_qxd4_after_opening_nxd4():
    """Sicilian-style 1.e4 c5 2.Nf3 Nc6 3.d4 cxd4 4.Nxd4 — answer with ...Qxd4 (chess.js SAN)."""
    if not game_moves or len(game_moves) < 7:
        return None
    if _normalize_san_for_engine_replay(game_moves[-1]) != 'Nxd4':
        return None
    expected = ['e4', 'c5', 'Nf3', 'Nc6', 'd4', 'cxd4']
    for i, exp in enumerate(expected):
        if _normalize_san_for_engine_replay(game_moves[i]) != exp:
            return None
    return 'Qxd4'


def _format_promotion_move_from_source(source_piece, placed_piece, from_row, from_col, to_row, to_col, captured_piece):
    if _is_white_pawn_promotion_move(from_row, source_piece, to_row):
        prom = placed_piece if placed_piece in WHITE_PROMOTION_PIECES else 'Q'
        prefix = indices_to_pos_col(from_col) + 'x' if captured_piece in BLACK_PIECES else ''
        return prefix + indices_to_pos(to_row, to_col) + '=' + prom
    if _is_black_pawn_promotion_move(from_row, source_piece, to_row):
        prom = placed_piece if placed_piece in BLACK_PROMOTION_PIECES else 'q'
        prefix = indices_to_pos_col(from_col) + 'x' if captured_piece in WHITE_PIECES else ''
        return prefix + indices_to_pos(to_row, to_col) + '=' + prom.upper()
    return None


def pos_to_indices(pos):
    """Algebraic square → board[row][col] (rank 1 = row 0, matches chess.js / FEN)."""
    col = ord(pos[0].lower()) - ord('a')
    row = int(pos[1]) - 1
    return row, col

def indices_to_pos(row, col):
    return chr(ord('a') + col) + str(row + 1)

def indices_to_pos_col(col):
    return chr(ord('a') + col)

def print_board(board):
    print("  a b c d e f g h")
    print(" +-----------------+")
    for r in range(8):
        row_str = str(8 - r) + "| "
        for c in range(8):
            row_str += board[r][c] + " "
        print(row_str + "|")
    print(" +-----------------+")
    print()  # Print a space after the board

#def print_moves(turn, number_of_moves, game_moves):
 #   output = ""
  #  for i, move in enumerate(game_moves):
   #     if i % 2 == 0:  # White's move
    #        output += f" {number_of_moves + 1}. {move}"
     #   else:  # Black's move
      #      output += f" {move}"
    #return output

def print_piece_move(board, best_piece, best_row, best_col, target_row, target_col, piece, color):
    promotion_move = _format_promotion_move(best_piece, best_row, best_col, target_row, target_col, piece)
    if promotion_move:
        move_played = promotion_move
        opponent_color = 'w' if color == 'b' else 'b'
        opp_king_row, opp_king_col = find_king(board, opponent_color)
        if opp_king_row != -1 and is_king_in_check(board, opp_king_row, opp_king_col, opponent_color):
            move_played += '+'
        return move_played
    disambiguation = get_move_disambiguation(board, best_piece, best_row, best_col, target_row, target_col)

    if color == 'b':
        if best_piece == 'p' and target_row == 0 and best_row == 1:
            if piece in WHITE_PIECES:
                move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + '=Q'
            else:
                move_played = indices_to_pos(target_row, target_col) + '=Q'
        else:
            if disambiguation:
                if piece in WHITE_PIECES:
                    move_played = best_piece.upper() + disambiguation + 'x' + indices_to_pos(target_row, target_col)
                else:
                    move_played = best_piece.upper() + disambiguation + indices_to_pos(target_row, target_col)
            else:
                if best_piece != 'p':
                    if piece in WHITE_PIECES:
                        move_played = best_piece.upper() + 'x' + indices_to_pos(target_row, target_col)
                    else:
                        move_played = best_piece.upper() + indices_to_pos(target_row, target_col)
                else:
                    if piece in WHITE_PIECES:
                        move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col)
                    else:
                        move_played = indices_to_pos(target_row, target_col)
    elif color == 'w':
        if best_piece == 'P' and target_row == 7 and best_row == 6:
            if piece in BLACK_PIECES:
                move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + '=Q'
            else:
                move_played = indices_to_pos(target_row, target_col) + '=Q'
        else:
            if disambiguation:
                if piece in BLACK_PIECES:
                    move_played = best_piece.upper() + disambiguation + 'x' + indices_to_pos(target_row, target_col)
                else:
                    move_played = best_piece.upper() + disambiguation + indices_to_pos(target_row, target_col)
            else:
                if best_piece != 'P':
                    if piece in BLACK_PIECES:
                        move_played = best_piece.upper() + 'x' + indices_to_pos(target_row, target_col)
                    else:
                        move_played = best_piece.upper() + indices_to_pos(target_row, target_col)
                else:
                    if piece in BLACK_PIECES:
                        move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col)
                    else:
                        move_played = indices_to_pos(target_row, target_col)

    # Check if this move puts opponent in check
    opponent_color = 'w' if color == 'b' else 'b'
    opp_king_row, opp_king_col = find_king(board, opponent_color)
    if opp_king_row != -1 and is_king_in_check(board, opp_king_row, opp_king_col, opponent_color):
        move_played += '+'

    return move_played

def _apply_debug_move(board, piece, from_row, from_col, to_row, to_col, color):
    if piece == '0-0':
        if color == 'b':
            board[7][7] = '0'
            board[7][5] = 'r'
            board[7][6] = 'k'
            board[7][4] = '0'
        else:
            board[0][7] = '0'
            board[0][5] = 'R'
            board[0][6] = 'K'
            board[0][4] = '0'
        return

    if piece == '0-0-0':
        if color == 'b':
            board[7][0] = '0'
            board[7][3] = 'r'
            board[7][2] = 'k'
            board[7][4] = '0'
        else:
            board[0][0] = '0'
            board[0][3] = 'R'
            board[0][2] = 'K'
            board[0][4] = '0'
        return

    source_piece = _promotion_source_piece(piece, from_row, to_row)
    board[from_row][from_col] = '0'
    if _is_promotion_placed_piece(piece, from_row, to_row):
        board[to_row][to_col] = piece
    elif source_piece == 'p' and color == 'b' and to_row == 0:
        board[to_row][to_col] = 'q'
    elif source_piece == 'P' and color == 'w' and to_row == 7:
        board[to_row][to_col] = 'Q'
    else:
        board[to_row][to_col] = piece

def format_debug_move(board_before, piece, from_row, from_col, to_row, to_col, captured_piece, color):
    debug_board = fast_copy_board(board_before)
    _apply_debug_move(debug_board, piece, from_row, from_col, to_row, to_col, color)
    debug_captured_piece = captured_piece

    # Pawn captures should always be logged with "x", including en passant where
    # the target square is empty in the pre-move board state.
    source_piece = _promotion_source_piece(piece, from_row, to_row)
    if source_piece in {'p', 'P'} and from_col != to_col and captured_piece == '0':
        debug_captured_piece = 'P' if color == 'b' else 'p'

    if piece == '0-0':
        move_played = 'O-O'
    elif piece == '0-0-0':
        move_played = 'O-O-O'
    else:
        source_piece_before = board_before[from_row][from_col]
        move_played = _format_promotion_move_from_source(
            source_piece_before, piece, from_row, from_col, to_row, to_col, debug_captured_piece
        )
        if move_played is None:
            move_played = print_piece_move(debug_board, piece, from_row, from_col, to_row, to_col, debug_captured_piece, color)

    opponent_color = 'w' if color == 'b' else 'b'
    opp_king_row, opp_king_col = find_king(debug_board, opponent_color)
    if (opp_king_row != -1 and is_king_in_check(debug_board, opp_king_row, opp_king_col, opponent_color)
            and not move_played.endswith('+')):
        move_played += '+'

    return move_played

def log_move_analysis(analyzed_move, predicted_move_1, predicted_move_2, current_score, board_after_third_move):
    if not DEBUG_LOGS:
        return

    print("=" * 52)
    print(f"Analyzed move      : {analyzed_move}")
    print(f"Predicted reply    : {predicted_move_1}")
    print(f"Predicted follow-up: {predicted_move_2}")
    print(f"Score              : {current_score}")
    print("Board after move 3 :")
    print_board(board_after_third_move)
    print("=" * 52)

@contextlib.contextmanager
def _engine_stdout_context():
    global _DEVNULL
    if DEBUG_LOGS or not SUPPRESS_ENGINE_STDOUT:
        yield
        return
    if _DEVNULL is None or _DEVNULL.closed:
        _DEVNULL = open(os.devnull, 'w')
    with contextlib.redirect_stdout(_DEVNULL):
        yield

def clean_move(move):
    return MOVE_CLEAN_REGEX.sub('', move).replace('O-O-O', '0-0-0').replace('O-O', '0-0')


# Helper function to update global king positions when they move
def update_king_position(piece, from_row, from_col, to_row, to_col):
    global white_king_row, white_king_col, black_king_row, black_king_col
    if piece == 'K':
        white_king_row = to_row
        white_king_col = to_col
    elif piece == 'k':
        black_king_row = to_row
        black_king_col = to_col


def find_king(board, color):
    # Hybrid approach: Try global variables first, but verify against board
    # This ensures correctness during analysis while staying fast for main game
    global white_king_row, white_king_col, black_king_row, black_king_col

    if color == 'w':
        # Check if global position matches board (for main game speed)
        if (0 <= white_king_row < 8 and 0 <= white_king_col < 8 and
            board[white_king_row][white_king_col] == 'K'):
            return white_king_row, white_king_col
        # Fallback: scan board (for analysis/temporary positions)
        for r in range(8):
            row_data = board[r]
            for c in range(8):
                if row_data[c] == 'K':
                    return r, c
    else:
        # Check if global position matches board (for main game speed)
        if (0 <= black_king_row < 8 and 0 <= black_king_col < 8 and
            board[black_king_row][black_king_col] == 'k'):
            return black_king_row, black_king_col
        # Fallback: scan board (for analysis/temporary positions)
        for r in range(8):
            row_data = board[r]
            for c in range(8):
                if row_data[c] == 'k':
                    return r, c

    return -1, -1  # Should not happen in a valid game


# Fast board copying - much faster than deepcopy for 8x8 lists
def fast_copy_board(board):
    return [r[:] for r in board]

def set_key_squares(board):
    key_squares = []
    for row in range(8):
        for col in range(8):
            if board[row][col] == '0':
                key_squares.append((row, col))
    return key_squares

def initialize_board():
    # On a web server, you cannot use input().
    # This will now always return the standard starting chess board.
    # If you want to load custom boards, you'll need a separate Flask endpoint for it.
    board = [
        ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'],
        ['P', 'P', 'P', 'P', 'P', 'P', 'P', 'P'],
        ['0', '0', '0', '0', '0', '0', '0', '0'],
        ['0', '0', '0', '0', '0', '0', '0', '0'],
        ['0', '0', '0', '0', '0', '0', '0', '0'],
        ['0', '0', '0', '0', '0', '0', '0', '0'],
        ['p', 'p', 'p', 'p', 'p', 'p', 'p', 'p'],
        ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r']
    ]
    return board

# --- Global Variables ---
draws = 0
fifty_move_rule = 0
wins = 0
castled = False
castled_white = False
dragon = True
middlegame = False
opening = False
endgame = False
bots = False
fake_castled_black = False
edge_up_black_king = False
edge_down_black_king = False
edge_left_black_king = False
edge_right_black_king = False
edge_up_white_king = False
edge_down_white_king = False
edge_left_white_king = False
edge_right_white_king = False
number_of_moves = 0
white_move_count = 0  # Track white's move number
black_move_count = 0  # Track black's move number
king_move = 0
king_move_white = 0
game_moves = []
scores = {}
position_history = defaultdict(int)
engine_running = True

# --- Multi-game sessions (each game_id has its own snapshot) ---
_GAMES_LOCK = threading.RLock()
# game_id (uuid str) -> { 'active_since': epoch seconds, 'snapshot': dict }
# Process-local only: one WSGI worker (or sticky sessions) so /start, /heartbeat, and /move share GAMES.
GAMES = {}
GAME_LOCK_TTL = 3600  # seconds before a silent-abandoned game is auto-removed
MAX_CONCURRENT_GAMES = min(8, max(2, (os.cpu_count() or 2) * 2))
MAX_ACTIVE_GAMES_PER_ACCOUNT = 3
MOVE_POOL_PROCESSES = min(8, max(2, os.cpu_count() or 2))
_MOVE_POOL = None
_MOVE_POOL_LOCK = threading.Lock()
_INLINE_ENGINE_LOCK = threading.Lock()  # single-game and inline fallback (serialized)
_GAME_MOVE_LOCKS = {}
_GAME_MOVE_LOCKS_LOCK = threading.Lock()
# One dedicated subprocess per game_id (when enabled) holds engine globals; moves are cheap IPC.
# Tried for every active game so adding a second session does not move game 1 from the fork pool
# onto a dedicated worker mid-flight, and concurrent games do not share pool workers.
_DEDICATED_WORKERS = {}  # gid -> {'proc', 'conn', 'lock'}
_DEDICATED_WORKERS_LOCK = threading.Lock()
_MP_CTX = None
_MP_CTX_LOCK = threading.Lock()

# Async move jobs: single-threaded WSGI would otherwise block the whole worker on pool.apply().
# POST /move enqueues work and returns 202 + job_id; GET /move_result/<job_id> returns the move when ready.
_MOVE_JOBS_LOCK = threading.Lock()
MOVE_JOBS = {}  # job_id -> {'status': 'pending'|'done'|'error', 'created': float, 'move': str|None, 'error': str|None}
MAX_IN_FLIGHT_MOVE_JOBS = max(24, MAX_CONCURRENT_GAMES * 6)
_MOVE_BG_SEM = threading.Semaphore(MAX_IN_FLIGHT_MOVE_JOBS)
# At most one in-flight async /move job per game_id so overlapping POSTs cannot corrupt GAMES or stdout.
_PENDING_MOVE_JOB_BY_GAME = {}  # game_id -> job_id
# Post-reset snapshot for new games when /start cannot take _INLINE_ENGINE_LOCK (another game searching inline).
_FRESH_START_SNAPSHOT_TEMPLATE = None
_FRESH_START_SNAPSHOT_LOCK = threading.Lock()


def _move_request_ply(data):
    """Client chess.js history length for duplicate reload detection."""
    hist = data.get('history')
    if isinstance(hist, list):
        return len(hist)
    try:
        return int(data.get('ply'))
    except (TypeError, ValueError):
        return None


def _same_move_request(last_result, move_notation, color, request_ply):
    if not last_result:
        return False
    if last_result.get('player_move') != move_notation:
        return False
    if last_result.get('reply_color') != color:
        return False
    if request_ply is not None and last_result.get('request_ply') != request_ply:
        return False
    return bool(last_result.get('move'))


def _remember_completed_move_result(gid, move_notation, color, request_ply, out_move):
    if not out_move:
        return
    san = out_move.get('move') if isinstance(out_move, dict) else out_move
    if not san:
        return
    with _GAMES_LOCK:
        if gid in GAMES:
            entry = {
                'player_move': move_notation,
                'reply_color': color,
                'request_ply': request_ply,
                'move': san,
                'created': time.time(),
            }
            if isinstance(out_move, dict) and out_move.get('from') and out_move.get('to'):
                entry['from'] = out_move['from']
                entry['to'] = out_move['to']
            GAMES[gid]['last_move_result'] = entry

ENGINE_STATE_KEYS = (
    'draws', 'fifty_move_rule', 'wins', 'castled', 'castled_white', 'dragon', 'middlegame', 'opening', 'endgame', 'bots',
    'fake_castled_black',
    'edge_up_black_king', 'edge_down_black_king', 'edge_left_black_king', 'edge_right_black_king',
    'edge_up_white_king', 'edge_down_white_king', 'edge_left_white_king', 'edge_right_white_king',
    'number_of_moves', 'white_move_count', 'black_move_count', 'king_move', 'king_move_white',
    'game_moves', 'scores', 'board', 'white_king_row', 'white_king_col', 'black_king_row', 'black_king_col',
    'position_history', 'engine_running', 'SCORING_VERSION', 'SCORING_MODIFIERS',
)


def _capture_engine_state_to_dict():
    """Pickle-friendly snapshot of engine globals (one game)."""
    g = globals()
    out = {}
    for key in ENGINE_STATE_KEYS:
        v = g.get(key, None)
        if key == 'position_history':
            out[key] = dict(v)
        elif key == 'board':
            out[key] = fast_copy_board(v)
        elif key == 'game_moves':
            out[key] = list(v)
        elif key == 'scores':
            out[key] = dict(v)
        elif key == 'SCORING_MODIFIERS':
            out[key] = dict(v)
        else:
            out[key] = v
    return out


def _restore_engine_state_from_dict(d):
    """Restore engine globals from a snapshot dict."""
    g = globals()
    for key in ENGINE_STATE_KEYS:
        if key not in d:
            continue
        val = d[key]
        if key == 'position_history':
            g[key] = defaultdict(int, val)
        elif key == 'board':
            g[key] = fast_copy_board(val)
        elif key == 'game_moves':
            g[key] = list(val)
        elif key == 'scores':
            g[key] = dict(val)
        elif key == 'SCORING_MODIFIERS':
            g[key] = dict(val)
        else:
            g[key] = val
    g['stop_event'] = threading.Event()
    g['timer_thread'] = None


def _copy_engine_snapshot(snap):
    """Copy a game snapshot without generic deepcopy overhead."""
    if snap is None:
        return None
    out = {}
    for key, val in snap.items():
        if key == 'position_history':
            out[key] = dict(val) if val is not None else {}
        elif key == 'board':
            out[key] = fast_copy_board(val)
        elif key == 'game_moves':
            out[key] = list(val) if val is not None else []
        elif key in {'scores', 'SCORING_MODIFIERS'}:
            out[key] = dict(val) if val is not None else {}
        else:
            out[key] = val
    return out


def _set_fresh_start_snapshot_template(snap):
    """Cache a canonical start position for /start when the inline lock is busy."""
    global _FRESH_START_SNAPSHOT_TEMPLATE
    with _FRESH_START_SNAPSHOT_LOCK:
        _FRESH_START_SNAPSHOT_TEMPLATE = _copy_engine_snapshot(snap)


def _new_game_snapshot_when_inline_lock_busy():
    """
    New game snapshot without taking _INLINE_ENGINE_LOCK (another game's inline /move may hold it).
    """
    global _FRESH_START_SNAPSHOT_TEMPLATE
    with _FRESH_START_SNAPSHOT_LOCK:
        template = _copy_engine_snapshot(_FRESH_START_SNAPSHOT_TEMPLATE)
    if template is None:
        with _INLINE_ENGINE_LOCK:
            saved = _capture_engine_state_to_dict()
            reset_engine_state()
            snap0 = _capture_engine_state_to_dict()
            _restore_engine_state_from_dict(saved)
        _set_fresh_start_snapshot_template(snap0)
        template = _copy_engine_snapshot(snap0)
    out = _copy_engine_snapshot(template)
    out['SCORING_MODIFIERS'] = dict(SCORING_MODIFIERS)
    out['SCORING_VERSION'] = SCORING_VERSION
    out['engine_running'] = True
    return out


def _prune_stale_games():
    global engine_running
    now = time.time()
    stale = []
    with _GAMES_LOCK:
        for gid, info in list(GAMES.items()):
            if now - info['active_since'] > GAME_LOCK_TTL:
                stale.append(gid)
        for gid in stale:
            GAMES.pop(gid, None)
        remaining_after = len(GAMES)
    for gid in stale:
        with _MOVE_JOBS_LOCK:
            pend_jid = _PENDING_MOVE_JOB_BY_GAME.pop(gid, None)
            if pend_jid:
                rec = MOVE_JOBS.get(pend_jid)
                if rec and rec.get('status') == 'pending':
                    rec['status'] = 'error'
                    rec['error'] = 'Game ended'
        _shutdown_dedicated_worker(gid)
        _drop_game_move_lock(gid)
    if stale:
        engine_running = remaining_after > 0


def _release_game_session(gid, account_key=None):
    """Remove one server game session, pending move jobs, and its dedicated worker."""
    global engine_running
    if not gid or not isinstance(gid, str):
        return False
    norm = _normalize_account_key(account_key) if account_key else None
    with _GAMES_LOCK:
        info = GAMES.get(gid)
        if info is None:
            remaining = len(GAMES)
        else:
            if norm:
                owner = (info.get('account') or '')
                if owner and owner != norm:
                    return False
            GAMES.pop(gid, None)
            remaining = len(GAMES)
    with _MOVE_JOBS_LOCK:
        pend_jid = _PENDING_MOVE_JOB_BY_GAME.pop(gid, None)
        if pend_jid:
            rec = MOVE_JOBS.get(pend_jid)
            if rec and rec.get('status') == 'pending':
                rec['status'] = 'error'
                rec['error'] = 'Game ended'
    _shutdown_dedicated_worker(gid)
    _drop_game_move_lock(gid)
    with _GAMES_LOCK:
        engine_running = len(GAMES) > 0
    return True


def _release_all_games_for_account(account_key):
    """Drop every in-flight session for one account (shelf resume after /stop was missed)."""
    norm = _normalize_account_key(account_key)
    if not norm:
        return 0
    with _GAMES_LOCK:
        gids = [
            gid
            for gid, info in GAMES.items()
            if (info.get('account') or '') == norm
        ]
    for gid in gids:
        _release_game_session(gid, account_key=norm)
    return len(gids)


def _shutdown_move_pool():
    global _MOVE_POOL
    with _MOVE_POOL_LOCK:
        try:
            if _MOVE_POOL is not None:
                _MOVE_POOL.terminate()
                _MOVE_POOL.join()
        except Exception:
            pass
        _MOVE_POOL = None


atexit.register(_shutdown_move_pool)


def _close_devnull():
    global _DEVNULL
    try:
        if _DEVNULL is not None:
            _DEVNULL.close()
    except Exception:
        pass
    _DEVNULL = None


atexit.register(_close_devnull)


def _ensure_move_pool():
    """Lazy fork-pool so different games' /move calls can run on different CPU cores (Linux)."""
    global _MOVE_POOL
    with _MOVE_POOL_LOCK:
        if _MOVE_POOL is not None:
            return _MOVE_POOL
        if os.environ.get('TRIFANGX_DISABLE_MOVE_POOL') == '1':
            return None
        try:
            ctx = multiprocessing.get_context('fork')
            _MOVE_POOL = ctx.Pool(processes=MOVE_POOL_PROCESSES)
        except (ValueError, OSError, AttributeError):
            _MOVE_POOL = None
        return _MOVE_POOL


def _restart_move_pool_after_modifier_change():
    """Workers forked at pool creation won't see updated SCORING_MODIFIERS; recycle pool."""
    _shutdown_move_pool()


def _get_mp_ctx():
    global _MP_CTX
    with _MP_CTX_LOCK:
        if _MP_CTX is not None:
            return _MP_CTX
        try:
            _MP_CTX = multiprocessing.get_context('fork')
        except ValueError:
            _MP_CTX = multiprocessing.get_context()
        return _MP_CTX


def _shutdown_dedicated_worker(gid):
    """Terminate the subprocess that runs engine search for this game_id."""
    with _DEDICATED_WORKERS_LOCK:
        rec = _DEDICATED_WORKERS.pop(gid, None)
    if not rec:
        return
    conn, proc = rec['conn'], rec['proc']
    lock = rec.get('lock')
    guard = lock if lock is not None else contextlib.nullcontext()
    with guard:
        try:
            if proc.is_alive():
                try:
                    conn.send({'cmd': 'shutdown'})
                except Exception:
                    pass
                proc.join(timeout=3.0)
                if proc.is_alive():
                    proc.terminate()
                    proc.join(timeout=2.0)
        except Exception:
            try:
                proc.terminate()
            except Exception:
                pass
        try:
            conn.close()
        except Exception:
            pass


def _shutdown_all_dedicated_workers():
    with _DEDICATED_WORKERS_LOCK:
        gids = list(_DEDICATED_WORKERS.keys())
    for gid in gids:
        _shutdown_dedicated_worker(gid)


atexit.register(_shutdown_all_dedicated_workers)


def _get_game_move_lock(gid):
    with _GAME_MOVE_LOCKS_LOCK:
        lock = _GAME_MOVE_LOCKS.get(gid)
        if lock is None:
            lock = threading.Lock()
            _GAME_MOVE_LOCKS[gid] = lock
        return lock


def _drop_game_move_lock(gid):
    with _GAME_MOVE_LOCKS_LOCK:
        _GAME_MOVE_LOCKS.pop(gid, None)


def _game_worker_entry(conn, initial_snap):
    """Child process: restore snapshot once, then serve move commands (no full snapshot per move)."""
    import traceback
    try:
        _restore_engine_state_from_dict(initial_snap)
        _clear_engine_caches()
    except Exception as e:
        try:
            conn.send({'ok': False, 'error': f'worker init: {e}'})
        except Exception:
            pass
        try:
            conn.close()
        except Exception:
            pass
        return
    while True:
        try:
            msg = conn.recv()
        except (EOFError, BrokenPipeError, OSError):
            break
        if not isinstance(msg, dict):
            continue
        if msg.get('cmd') == 'shutdown':
            break
        if msg.get('cmd') != 'move':
            try:
                conn.send({'ok': False, 'error': 'unknown cmd'})
            except Exception:
                break
            continue
        try:
            return_move = _compute_engine_move_reply(
                msg.get('move'),
                msg.get('color', 'white'),
                msg.get('history'),
                msg.get('history_verbose'),
            )
            out_snap = _capture_engine_state_to_dict()
            payload = _build_move_response(return_move)
            payload['snap'] = out_snap
            payload['ok'] = True
            conn.send(payload)
        except Exception as e:
            try:
                conn.send({'ok': False, 'error': str(e), 'trace': traceback.format_exc()})
            except Exception:
                break
    try:
        conn.close()
    except Exception:
        pass


def _ensure_dedicated_worker(gid):
    """Return (conn, lock) for gid's subprocess, starting it from GAMES[gid]['snapshot'] if needed."""
    with _DEDICATED_WORKERS_LOCK:
        rec = _DEDICATED_WORKERS.get(gid)
        if rec and rec['proc'].is_alive():
            return rec['conn'], rec['lock']
    with _GAMES_LOCK:
        if gid not in GAMES:
            return None, None
        snap = _copy_engine_snapshot(GAMES[gid]['snapshot'])
    ctx = _get_mp_ctx()
    parent_conn, child_conn = ctx.Pipe(duplex=True)
    lock = threading.RLock()
    proc = ctx.Process(target=_game_worker_entry, args=(child_conn, snap), daemon=True)
    try:
        proc.start()
    except Exception as e:
        print(f'dedicated worker start failed: {e}')
        try:
            parent_conn.close()
        except Exception:
            pass
        try:
            child_conn.close()
        except Exception:
            pass
        return None, None
    try:
        child_conn.close()
    except Exception:
        pass
    if not proc.is_alive():
        try:
            parent_conn.close()
        except Exception:
            pass
        return None, None
    with _DEDICATED_WORKERS_LOCK:
        old = _DEDICATED_WORKERS.pop(gid, None)
        if old:
            oconn, oproc = old['conn'], old['proc']
            try:
                if oproc.is_alive():
                    try:
                        oconn.send({'cmd': 'shutdown'})
                    except Exception:
                        pass
                    oproc.join(timeout=1.0)
                    if oproc.is_alive():
                        oproc.terminate()
            except Exception:
                pass
            try:
                oconn.close()
            except Exception:
                pass
        _DEDICATED_WORKERS[gid] = {'proc': proc, 'conn': parent_conn, 'lock': lock}
    return parent_conn, lock


def _dedicated_worker_move(gid, move_notation, color, client_history=None, client_history_verbose=None):
    """Run one search in gid's subprocess. Returns (move_san_or_None, err_or_None)."""
    conn, lock = _ensure_dedicated_worker(gid)
    if conn is None:
        return None, 'Engine worker failed to start'
    with lock:
        try:
            conn.send({
                'cmd': 'move',
                'move': move_notation,
                'color': color,
                'history': client_history,
                'history_verbose': client_history_verbose,
            })
            resp = conn.recv()
        except (EOFError, BrokenPipeError, OSError) as e:
            _shutdown_dedicated_worker(gid)
            return None, str(e)
    if not resp.get('ok'):
        err = resp.get('error', 'worker failure')
        _shutdown_dedicated_worker(gid)
        return None, err
    new_snap = resp.get('snap')
    raw_mv = resp.get('move')
    if new_snap is not None:
        with _GAMES_LOCK:
            if gid in GAMES:
                GAMES[gid]['snapshot'] = new_snap
                GAMES[gid]['active_since'] = time.time()
    if not raw_mv:
        return None, 'Engine failed to generate move'
    with _GAMES_LOCK:
        if gid not in GAMES:
            return None, 'Game ended'
    if isinstance(raw_mv, dict) and raw_mv.get('move'):
        return raw_mv, None
    return _build_move_response(raw_mv), None


def _account_username_from_payload(data):
    """Ahrenslabs account name from JSON (sent by chess_engine.html)."""
    if not data:
        return 'Player'
    for key in ('username', 'user', 'account', 'player'):
        val = data.get(key)
        if val is not None and str(val).strip():
            return str(val).strip()[:80]
    return 'Player'


def _normalize_account_key(raw):
    """Normalized key for per-account limits (must match client `ahrenslabs_username`, case-insensitive)."""
    if raw is None:
        return ''
    s = str(raw).strip().lower()
    return s[:80] if s else ''


# King position tracking - eliminates expensive find_king() board scans
white_king_row = 0
white_king_col = 4
black_king_row = 7
black_king_col = 4

board = initialize_board()

# --- Flask App Initialization (ONLY ONCE) ---
app = Flask(__name__)
CORS(app, resources={r"/*": {
    "origins": "https://ahrenslabs.com",
    "methods": ["GET", "POST", "OPTIONS"],
    "allow_headers": ["Content-Type"],
    "supports_credentials": False
}})
# --- Flask Routes ---
@app.route('/status', methods=['GET'])
def engine_status():
    """Return whether the server is at max concurrent games (waiting-room banner)."""
    _prune_stale_games()
    account_key = _normalize_account_key(
        request.args.get('account') or request.args.get('username') or ''
    )
    with _GAMES_LOCK:
        n = len(GAMES)
        my_n = (
            sum(1 for info in GAMES.values() if (info.get('account') or '') == account_key)
            if account_key
            else None
        )
    at_capacity = n >= MAX_CONCURRENT_GAMES
    out = {
        "occupied": at_capacity,
        "active_games": n,
        "max_games": MAX_CONCURRENT_GAMES,
    }
    if account_key:
        out["my_active_games"] = my_n
        out["my_max_games"] = MAX_ACTIVE_GAMES_PER_ACCOUNT
        out["my_slots_full"] = my_n >= MAX_ACTIVE_GAMES_PER_ACCOUNT
    out["api_version"] = TRIFANGX_API_VERSION
    out["features"] = ["sync", "resume_sync"]
    return jsonify(out)


@app.route('/heartbeat', methods=['POST'])
def heartbeat():
    """Keep a game session alive (call every ~30 s from the frontend)."""
    data = request.get_json() or {}
    gid = data.get('game_id')
    if not gid or not isinstance(gid, str):
        return jsonify({"ok": False, "error": "game_id required"}), 400
    with _GAMES_LOCK:
        if gid not in GAMES:
            return jsonify({"ok": False, "error": "Unknown or expired game_id"}), 400
        owner = (GAMES[gid].get('account') or '')
        if owner:
            claimed = _normalize_account_key(data.get('username') or data.get('account'))
            if not claimed:
                return jsonify({"ok": False, "error": "username required for this game"}), 400
            if claimed != owner:
                return jsonify({"ok": False, "error": "Access denied"}), 403
        GAMES[gid]['active_since'] = time.time()
    return jsonify({"ok": True})


@app.route('/start', methods=['POST'])
def start_engine():
    global engine_running
    data_start = request.get_json() or {}
    account_key = _normalize_account_key(
        data_start.get('username') or data_start.get('account') or ''
    )
    if not account_key:
        return jsonify({"error": "username is required to start a game"}), 400
    _prune_stale_games()
    with _GAMES_LOCK:
        if len(GAMES) >= MAX_CONCURRENT_GAMES:
            return jsonify({
                "error": "Server is at maximum concurrent games. Please try again shortly.",
            }), 503
        my_active = sum(1 for info in GAMES.values() if (info.get('account') or '') == account_key)
        if my_active >= MAX_ACTIVE_GAMES_PER_ACCOUNT:
            return jsonify({
                "error": (
                    f"You already have {MAX_ACTIVE_GAMES_PER_ACCOUNT} active games on this server. "
                    "Close or finish one (or wait for a session to expire) before starting another."
                ),
            }), 403
        n_existing = len(GAMES)
        gid = str(uuid.uuid4())
    # Do not hold _GAMES_LOCK while waiting on _INLINE_ENGINE_LOCK — /move must update GAMES after search.
    if n_existing == 0:
        with _INLINE_ENGINE_LOCK:
            reset_engine_state()
            snap = _capture_engine_state_to_dict()
        _set_fresh_start_snapshot_template(snap)
    else:
        if _INLINE_ENGINE_LOCK.acquire(blocking=False):
            try:
                saved = _capture_engine_state_to_dict()
                reset_engine_state()
                snap = _capture_engine_state_to_dict()
                _restore_engine_state_from_dict(saved)
            finally:
                _INLINE_ENGINE_LOCK.release()
            _set_fresh_start_snapshot_template(snap)
        else:
            snap = _new_game_snapshot_when_inline_lock_busy()
    with _GAMES_LOCK:
        if len(GAMES) >= MAX_CONCURRENT_GAMES:
            return jsonify({
                "error": "Server is at maximum concurrent games. Please try again shortly.",
            }), 503
        my_active = sum(1 for info in GAMES.values() if (info.get('account') or '') == account_key)
        if my_active >= MAX_ACTIVE_GAMES_PER_ACCOUNT:
            return jsonify({
                "error": (
                    f"You already have {MAX_ACTIVE_GAMES_PER_ACCOUNT} active games on this server. "
                    "Close or finish one (or wait for a session to expire) before starting another."
                ),
            }), 403
        engine_running = True
        GAMES[gid] = {
            'active_since': time.time(),
            'snapshot': snap,
            'account': account_key,
        }
    if os.environ.get('TRIFANGX_DISABLE_DEDICATED_WORKERS') != '1':

        def _warm_dedicated_worker():
            try:
                _ensure_dedicated_worker(gid)
            except Exception:
                pass

        threading.Thread(target=_warm_dedicated_worker, daemon=True).start()
    return jsonify({"message": "Engine started and state reset", "game_id": gid})


def _normalize_san_for_engine_replay(san):
    """Map chess.js SAN to engine literals for replay / dedup."""
    s = str(san or '').strip()
    if not s:
        return ''
    if s in ('O-O', '0-0'):
        return '0-0'
    if s in ('O-O-O', '0-0-0'):
        return '0-0-0'
    s = re.sub(r'\s+e\.p\.', '', s, flags=re.I)
    s = re.sub(r'[+#]', '', s)
    return s


def _engine_move_already_on_board(move_notation, notation_move, client_history=None):
    """After history replay, the client’s last ply is already on the board — do not apply again on /move."""
    needle = str(notation_move or move_notation or '').strip()
    if not needle:
        return False
    if isinstance(client_history, list) and client_history:
        if len(client_history) == len(game_moves):
            if _normalize_san_for_engine_replay(client_history[-1]) == _normalize_san_for_engine_replay(needle):
                return True
    if not game_moves:
        return False
    last = str(game_moves[-1]).strip()
    if last == needle:
        return True
    return _normalize_san_for_engine_replay(last) == _normalize_san_for_engine_replay(needle)


def _engine_history_matches_client(history):
    """True if chess.js history matches the engine's game_moves (normalized SAN)."""
    if not isinstance(history, list):
        return True
    if len(history) != len(game_moves):
        return False
    for client_san, engine_san in zip(history, game_moves):
        if _normalize_san_for_engine_replay(client_san) != _normalize_san_for_engine_replay(engine_san):
            return False
    return True


def _client_square_to_indices(square):
    """Map chess.js / FEN squares to engine board[row][col]."""
    row, col = pos_to_indices(str(square or '').strip().lower())
    if not (0 <= row < 8 and 0 <= col < 8):
        raise ValueError(f'bad square {square!r}')
    return row, col


def _normalize_client_verbose_history(raw):
    out = []
    if not isinstance(raw, list):
        return out
    for item in raw:
        if not isinstance(item, dict):
            continue
        fr = str(item.get('from') or '').strip().lower()
        to = str(item.get('to') or '').strip().lower()
        if len(fr) < 2 or len(to) < 2:
            continue
        out.append({
            'from': fr[:2],
            'to': to[:2],
            'promotion': str(item.get('promotion') or '').strip().lower()[:1],
            'san': str(item.get('san') or '').strip(),
        })
    return out


def _apply_client_verified_move(pl):
    """Apply one chess.js move (from/to) onto engine globals."""
    global number_of_moves, white_king_row, white_king_col, black_king_row, black_king_col, en_passant
    fr, fc = _client_square_to_indices(pl['from'])
    tr, tc = _client_square_to_indices(pl['to'])
    piece = board[fr][fc]
    san = pl.get('san') or (pl['from'] + pl['to'])
    if piece == '0':
        raise ValueError(f'Could not find piece for move: {san}')
    if piece == 'K' and abs(tc - fc) == 2:
        board[fr][fc] = '0'
        board[tr][tc] = 'K'
        if tc > fc:
            board[fr][7] = '0'
            board[fr][5] = 'R'
        else:
            board[fr][0] = '0'
            board[fr][3] = 'R'
        white_king_row, white_king_col = tr, tc
        en_passant = 'false'
        number_of_moves += 1
        game_moves.append(san)
        return
    if piece == 'k' and abs(tc - fc) == 2:
        board[fr][fc] = '0'
        board[tr][tc] = 'k'
        if tc > fc:
            board[fr][7] = '0'
            board[fr][5] = 'r'
        else:
            board[fr][0] = '0'
            board[fr][3] = 'r'
        black_king_row, black_king_col = tr, tc
        en_passant = 'false'
        number_of_moves += 1
        game_moves.append(san)
        return
    captured = board[tr][tc]
    if piece == 'P' and fc != tc and captured == '0':
        board[fr][tc] = '0'
    elif piece == 'p' and fc != tc and captured == '0':
        board[fr][tc] = '0'
    board[fr][fc] = '0'
    promo = pl.get('promotion') or ''
    if piece == 'P' and tr == 7:
        board[tr][tc] = {'q': 'Q', 'r': 'R', 'b': 'B', 'n': 'N'}.get(promo, 'Q')
    elif piece == 'p' and tr == 0:
        board[tr][tc] = {'q': 'q', 'r': 'r', 'b': 'b', 'n': 'n'}.get(promo, 'q')
    else:
        board[tr][tc] = piece
    if piece == 'K':
        white_king_row, white_king_col = tr, tc
    elif piece == 'k':
        black_king_row, black_king_col = tr, tc
    if piece == 'P' and fr == 1 and tr == 3:
        en_passant = fc
    elif piece == 'p' and fr == 6 and tr == 4:
        en_passant = fc
    else:
        en_passant = 'false'
    number_of_moves += 1
    game_moves.append(san)


def _replay_client_verbose_history(plies):
    global board
    with _engine_stdout_context():
        for i, pl in enumerate(plies or []):
            ply_num = i + 1
            try:
                _apply_client_verified_move(pl)
            except ValueError as e:
                san = pl.get('san') or (pl.get('from', '') + pl.get('to', ''))
                raise ValueError(f'Replay ply {ply_num} ({san}): {e}') from e


def _resync_engine_from_client_history(history, history_verbose=None):
    """Replay chess.js history on each /move (UCI when available — SAN coords differ from engine parse_move)."""
    verbose = _normalize_client_verbose_history(history_verbose)
    if verbose:
        if len(verbose) > 500:
            return
        reset_engine_state()
        _replay_client_verbose_history(verbose)
        return
    if not isinstance(history, list) or not history or len(history) > 500:
        return
    reset_engine_state()
    _replay_san_history(history)


def _replay_san_history(moves):
    """Apply a full SAN list onto current globals (no engine search). Chess.js order: white, black, …"""
    global board
    with _engine_stdout_context():
        for i, raw in enumerate(moves or []):
            san = _normalize_san_for_engine_replay(raw)
            if not san:
                continue
            notation_move = str(raw or san).strip()
            ply = i + 1
            try:
                # chess.js: even ply = white (uppercase), odd = black (lowercase).
                if i % 2 == 0:
                    if san in ('0-0', '0-0-0'):
                        players_turn(board, san, san)
                    else:
                        players_turn(board, san, notation_move)
                else:
                    if san in ('0-0', '0-0-0'):
                        players_turn_white(board, san, san)
                    else:
                        players_turn_white(board, san, notation_move)
            except ValueError as e:
                raise ValueError(f"Replay ply {ply} ({notation_move}): {e}") from e


def _apply_san_for_side(side, next_move, notation_move):
    if next_move in {'0-0', 'O-O'}:
        if side == 'w':
            players_turn(board, '0-0', '0-0')
        else:
            players_turn_white(board, '0-0', '0-0')
    elif next_move in {'0-0-0', 'O-O-O'}:
        if side == 'w':
            players_turn(board, '0-0-0', '0-0-0')
        else:
            players_turn_white(board, '0-0-0', '0-0-0')
    elif side == 'w':
        players_turn(board, next_move, notation_move)
    else:
        players_turn_white(board, next_move, notation_move)


@app.route('/sync', methods=['POST'])
def sync_engine_from_history():
    """Start a fresh game_id and replay move history so the client can resume after pause or expiry."""
    data = request.get_json() or {}
    account_key = _normalize_account_key(
        data.get('username') or data.get('account') or ''
    )
    if not account_key:
        return jsonify({"error": "username is required to sync a game"}), 400
    moves = data.get('moves') or data.get('history') or []
    if not isinstance(moves, list):
        return jsonify({"error": "moves must be an array"}), 400
    if len(moves) > 500:
        return jsonify({"error": "Too many moves to sync"}), 400
    _prune_stale_games()
    if data.get('resume'):
        _release_all_games_for_account(account_key)
    else:
        replace_gid = data.get('replace_game_id') or data.get('retire_game_id')
        if replace_gid and isinstance(replace_gid, str):
            _release_game_session(replace_gid.strip(), account_key=account_key)
    with _GAMES_LOCK:
        if len(GAMES) >= MAX_CONCURRENT_GAMES:
            return jsonify({
                "error": "Server is at maximum concurrent games. Please try again shortly.",
            }), 503
        my_active = sum(1 for info in GAMES.values() if (info.get('account') or '') == account_key)
        if my_active >= MAX_ACTIVE_GAMES_PER_ACCOUNT:
            return jsonify({
                "error": (
                    f"You already have {MAX_ACTIVE_GAMES_PER_ACCOUNT} active games on this server. "
                    "Close or finish one (or wait for a session to expire) before starting another."
                ),
            }), 403
        n_existing = len(GAMES)
        gid = str(uuid.uuid4())
    if n_existing == 0:
        with _INLINE_ENGINE_LOCK:
            reset_engine_state()
            try:
                _replay_san_history(moves)
            except Exception as e:
                return jsonify({"error": f"Could not replay moves: {e}"}), 400
            snap = _capture_engine_state_to_dict()
    else:
        with _INLINE_ENGINE_LOCK:
            try:
                saved = _capture_engine_state_to_dict()
                reset_engine_state()
                _replay_san_history(moves)
                snap = _capture_engine_state_to_dict()
                _restore_engine_state_from_dict(saved)
            except Exception as e:
                return jsonify({"error": f"Could not replay moves: {e}"}), 400
    with _GAMES_LOCK:
        if len(GAMES) >= MAX_CONCURRENT_GAMES:
            return jsonify({
                "error": "Server is at maximum concurrent games. Please try again shortly.",
            }), 503
        my_active = sum(1 for info in GAMES.values() if (info.get('account') or '') == account_key)
        if my_active >= MAX_ACTIVE_GAMES_PER_ACCOUNT:
            return jsonify({
                "error": (
                    f"You already have {MAX_ACTIVE_GAMES_PER_ACCOUNT} active games on this server. "
                    "Close or finish one (or wait for a session to expire) before starting another."
                ),
            }), 403
        engine_running = True
        GAMES[gid] = {
            'active_since': time.time(),
            'snapshot': snap,
            'account': account_key,
        }
    if os.environ.get('TRIFANGX_DISABLE_DEDICATED_WORKERS') != '1':

        def _warm_dedicated_worker():
            try:
                _ensure_dedicated_worker(gid)
            except Exception:
                pass

        threading.Thread(target=_warm_dedicated_worker, daemon=True).start()
    return jsonify({
        "message": "Engine synced from history",
        "game_id": gid,
        "plies": len(moves),
        "api_version": TRIFANGX_API_VERSION,
    })


@app.route('/stop', methods=['POST'])
def stop_engine():
    data = request.get_json() or {}
    gid = data.get('game_id')
    if not gid or not isinstance(gid, str):
        return jsonify({"error": "game_id required"}), 400
    claimed = _normalize_account_key(data.get('username') or data.get('account'))
    with _GAMES_LOCK:
        info = GAMES.get(gid)
    if info is not None and (info.get('account') or ''):
        if not claimed:
            return jsonify({"error": "username is required to stop this game"}), 400
        if claimed != (info.get('account') or ''):
            return jsonify({"error": "Access denied"}), 403
    _release_game_session(gid, account_key=claimed if claimed else None)
    return jsonify({"message": "Engine stopped and game released"})


@app.route('/game_finished', methods=['POST'])
def game_finished():
    """Print game result to server log (PythonAnywhere / gunicorn error log)."""
    data = request.get_json() or {}
    username = _account_username_from_payload(data)
    outcome = str(data.get('outcome') or data.get('result') or '').strip().lower()
    notation = str(data.get('notation') or '').strip()
    if not notation:
        notation = '(no moves)'
    if outcome in ('win', 'won', 'beat', 'victory'):
        print(f"{username} beat TrifangX — {notation}")
    elif outcome in ('loss', 'lost', 'defeat', 'resign', 'timeout', 'error'):
        print(f"{username} lost to TrifangX — {notation}")
    elif outcome in ('draw', 'tie'):
        print(f"{username} drew with TrifangX — {notation}")
    else:
        return jsonify({'ok': False, 'error': 'Unknown outcome; use win, loss, or draw'}), 400
    return jsonify({'ok': True})


def reset_engine_state():
    global draws, fifty_move_rule, wins, castled, castled_white
    global dragon, middlegame, opening, endgame, bots
    global fake_castled_black, edge_up_black_king, edge_down_black_king
    global edge_left_black_king, edge_right_black_king
    global edge_up_white_king, edge_down_white_king
    global edge_left_white_king, edge_right_white_king
    global number_of_moves, king_move, king_move_white
    global white_move_count, black_move_count
    global position_history, stop_event, timer_thread
    global game_moves, scores, board # Make sure board is also reset
    global white_king_row, white_king_col, black_king_row, black_king_col

    draws = 0
    fifty_move_rule = 0
    wins = 0
    castled = False
    castled_white = False
    dragon = True
    middlegame = False
    opening = False
    endgame = False
    bots = False
    fake_castled_black = False
    edge_up_black_king = False
    edge_down_black_king = False
    edge_left_black_king = False
    edge_right_black_king = False
    edge_up_white_king = False
    edge_down_white_king = False
    edge_left_white_king = False
    edge_right_white_king = False
    number_of_moves = 0
    white_move_count = 0
    black_move_count = 0
    king_move = 0
    king_move_white = 0
    position_history = defaultdict(int)
    stop_event = threading.Event()
    timer_thread = None
    game_moves = []
    scores = {}
    # Reset caches (new game state)
    global SCORING_VERSION
    SCORING_VERSION += 1
    # Reset king positions to starting squares
    white_king_row = 0
    white_king_col = 4
    black_king_row = 7
    black_king_col = 4
    board = initialize_board() # Reset board to initial state


def _compute_engine_move_reply(move_notation, color, client_history=None, client_history_verbose=None):
    """Run one engine reply using current module globals (board, etc.)."""
    with _engine_stdout_context():
        _resync_engine_from_client_history(client_history, client_history_verbose)
        notation_move = move_notation.strip() if move_notation else None
        skip_player_apply = bool(
            move_notation and _engine_move_already_on_board(move_notation, notation_move, client_history)
        )
        if move_notation and not skip_player_apply:
            mover = 'w' if (len(game_moves) % 2 == 0) else 'b'
            next_move = move_notation.strip()
            cleaned_move = clean_move(next_move)
            if len(cleaned_move) == 4 and next_move not in ('0-0-0', 'O-O-O'):
                long_mv = convert_to_long_algebraic(cleaned_move, board, mover)
                if long_mv:
                    next_move = long_mv
            _apply_san_for_side(mover, next_move, notation_move)
        side_to_move = 'w' if (len(game_moves) % 2 == 0) else 'b'
        if side_to_move == 'w':
            return_move = best_move_function(board, 'false', 'false')
        else:
            return_move = best_move_black(board, 'false', 'false')
        if return_move:
            cleaned_return = clean_move(return_move)
            if len(cleaned_return) == 5 and return_move not in {'0-0-0', '0-0'}:
                return_move = convert_long_move(return_move)
    return return_move


def _worker_move(bundle):
    """Runs in a forked worker (Linux) so each game can search on a different CPU core."""
    snapshot, move_notation, color, client_history, client_history_verbose = bundle
    _restore_engine_state_from_dict(snapshot)
    _clear_engine_caches()
    return_move = _compute_engine_move_reply(move_notation, color, client_history, client_history_verbose)
    return _capture_engine_state_to_dict(), return_move


def _pool_worker_move_commit(gid, snap, move_notation, color, pool, client_history=None, client_history_verbose=None):
    """Run _worker_move in the fork pool and commit snapshot if the game is still active."""
    if snap is None:
        with _GAMES_LOCK:
            if gid not in GAMES:
                return None, 'Unknown or expired game_id'
            snap = _copy_engine_snapshot(GAMES[gid]['snapshot'])
    new_snap, return_move = pool.apply(
        _worker_move, ((snap, move_notation, color, client_history, client_history_verbose),)
    )
    with _GAMES_LOCK:
        if gid in GAMES:
            GAMES[gid]['snapshot'] = new_snap
            GAMES[gid]['active_since'] = time.time()
        else:
            return None, 'Game ended'
    if not return_move:
        return None, 'Engine failed to generate move'
    return _build_move_response(return_move), None


def _normalize_engine_move_for_json(return_move):
    if return_move == '0-0':
        return 'O-O'
    if return_move == '0-0-0':
        return 'O-O-O'
    return return_move


def _resolve_san_on_board(san):
    """Return (from_row, from_col, to_row, to_col) for engine reply SAN on current board."""
    if not san:
        return None, None, None, None
    s = str(san).strip()
    if s in ('O-O', '0-0'):
        if len(game_moves) % 2 == 0:
            return 0, 4, 0, 6
        return 7, 4, 7, 6
    if s in ('O-O-O', '0-0-0'):
        if len(game_moves) % 2 == 0:
            return 0, 4, 0, 2
        return 7, 4, 7, 2
    if len(clean_move(s)) == 5 and s not in ('0-0-0', '0-0'):
        try:
            piece, from_row_ch, from_col_ch, to_row_ch, to_col_ch = extract_long_algebraic(clean_move(s))
            fr, fc = pos_to_indices(from_col_ch + from_row_ch)
            tr, tc = pos_to_indices(to_col_ch + to_row_ch)
            return fr, fc, tr, tc
        except ValueError:
            pass
    if is_pawn_capture(s):
        from_col = pos_to_indices_col(s[0])
        tr, tc = pos_to_indices(s[2:4])
        side = 'w' if len(game_moves) % 2 == 0 else 'b'
        if side == 'w':
            return tr + 1, from_col, tr, tc
        return tr - 1, from_col, tr, tc
    cleaned = clean_move(s)
    piece, to_col, to_row, disambig = parse_move(cleaned)
    if not piece or to_col is None or to_row is None:
        return None, None, None, None
    tr, tc = pos_to_indices(str(to_col) + str(to_row))
    side = 'w' if (len(game_moves) % 2 == 0) else 'b'
    fr, fc = convert_move(board, tr, tc, piece.lower(), side)
    if fr is None:
        fr, fc = _find_san_from_square(board, piece, tr, tc, side, disambig)
    if fr is None:
        return None, None, None, None
    return fr, fc, tr, tc


def _build_move_response(return_move):
    """JSON payload for clients (SAN + from/to squares in chess.js coordinates)."""
    san = _normalize_engine_move_for_json(return_move) if return_move else None
    out = {'move': san}
    if not san:
        return out
    fr, fc, tr, tc = _resolve_san_on_board(return_move)
    if fr is not None:
        out['from'] = indices_to_pos(fr, fc)
        out['to'] = indices_to_pos(tr, tc)
    return out


def _execute_move_core(gid, snap, move_notation, color, client_history=None, client_history_verbose=None):
    """Run one search and write GAMES[gid] snapshot. Returns (move_san_or_None, error_message_or_None).

    Prefer one dedicated subprocess per game_id when enabled (any number of games) so each search
    runs in its own process and concurrent games do not share fork-pool workers or switch paths
    when a second game starts. Fork pool is fallback after dedicated failure; TRIFANGX_FORCE_MOVE_POOL=1
    uses only the pool (no dedicated). TRIFANGX_DISABLE_MOVE_POOL=1 or unavailable pool skips pool.
    TRIFANGX_DISABLE_DEDICATED_WORKERS=1 skips dedicated (pool then inline). Inline path holds
    _INLINE_ENGINE_LOCK so /stop during engine think can block the next /start until search ends.
    """
    move_lock = _get_game_move_lock(gid)
    with move_lock:
        return _execute_move_core_locked(gid, snap, move_notation, color, client_history, client_history_verbose)


def _execute_move_core_locked(gid, snap, move_notation, color, client_history=None, client_history_verbose=None):
    """Implementation for _execute_move_core; caller holds this game's move lock."""
    try:
        with _GAMES_LOCK:
            n = len(GAMES)
        force_pool = os.environ.get('TRIFANGX_FORCE_MOVE_POOL') == '1'
        pool = _ensure_move_pool() if os.environ.get('TRIFANGX_DISABLE_MOVE_POOL') != '1' else None
        if force_pool and pool is None:
            force_pool = False

        # Force fork-pool only (debug / tuning): never try dedicated first.
        if pool is not None and force_pool:
            out, err = _pool_worker_move_commit(
                gid, snap, move_notation, color, pool, client_history, client_history_verbose
            )
            if err is None:
                return out, None
            print(f'TrifangX: fork pool move failed ({err}); no fallback per TRIFANGX_FORCE_MOVE_POOL')
            return None, err

        use_dedicated = os.environ.get('TRIFANGX_DISABLE_DEDICATED_WORKERS') != '1'
        if use_dedicated:
            out, err = _dedicated_worker_move(gid, move_notation, color, client_history, client_history_verbose)
            if err is None:
                return out, None
            print(f'dedicated worker: {err}; falling back to fork pool or inline')

        if pool is not None:
            out, err = _pool_worker_move_commit(
                gid, snap, move_notation, color, pool, client_history, client_history_verbose
            )
            if err is None:
                return out, None
            print(f'TrifangX: fork pool move failed ({err}); falling back to inline')

        with _GAMES_LOCK:
            if gid not in GAMES:
                return None, 'Unknown or expired game_id'
            if snap is None:
                snap = _copy_engine_snapshot(GAMES[gid]['snapshot'])
        with _INLINE_ENGINE_LOCK:
            _restore_engine_state_from_dict(snap)
            return_move = _compute_engine_move_reply(
                move_notation, color, client_history, client_history_verbose
            )
            new_snap = _capture_engine_state_to_dict()
        with _GAMES_LOCK:
            if gid in GAMES:
                GAMES[gid]['snapshot'] = new_snap
                GAMES[gid]['active_since'] = time.time()
            else:
                return None, 'Game ended'
        if not return_move:
            return None, 'Engine failed to generate move'
        return _build_move_response(return_move), None
    except Exception as e:
        import traceback
        print(f"ERROR in move: {e}")
        print(traceback.format_exc())
        return None, str(e)


def _run_move_job(job_id, gid, snap, move_notation, color, request_ply, client_history=None, client_history_verbose=None):
    """Background thread: run search (pool or inline), then publish result for /move_result."""
    err_text = None
    out_move = None
    try:
        out_move, err_text = _execute_move_core(
            gid, snap, move_notation, color, client_history, client_history_verbose
        )
    finally:
        try:
            _MOVE_BG_SEM.release()
        except ValueError:
            pass
    if not err_text:
        _remember_completed_move_result(gid, move_notation, color, request_ply, out_move)
    with _MOVE_JOBS_LOCK:
        rec = MOVE_JOBS.get(job_id)
        if not rec:
            if _PENDING_MOVE_JOB_BY_GAME.get(gid) == job_id:
                _PENDING_MOVE_JOB_BY_GAME.pop(gid, None)
            return
        if err_text:
            rec['status'] = 'error'
            rec['error'] = err_text
        else:
            rec['status'] = 'done'
            if isinstance(out_move, dict):
                rec['move'] = out_move.get('move')
                rec['from'] = out_move.get('from')
                rec['to'] = out_move.get('to')
            else:
                rec['move'] = out_move
        if _PENDING_MOVE_JOB_BY_GAME.get(gid) == job_id:
            _PENDING_MOVE_JOB_BY_GAME.pop(gid, None)


@app.route('/move', methods=['POST'])
def get_move():
    """Run engine reply. Single active game: synchronous 200 + {move} (lowest latency). Multiple games: 202 + job."""
    data = request.get_json() or {}
    gid = data.get('game_id')
    if not gid or not isinstance(gid, str):
        return jsonify({'error': 'game_id required'}), 400
    move_notation = data.get('move')
    color = data.get('color', 'white')
    request_ply = _move_request_ply(data)
    client_history = data.get('history')
    if not isinstance(client_history, list):
        moves_alt = data.get('moves')
        client_history = moves_alt if isinstance(moves_alt, list) else None
    client_history_verbose = _normalize_client_verbose_history(data.get('history_verbose'))
    if not client_history_verbose and isinstance(data.get('historyVerbose'), list):
        client_history_verbose = _normalize_client_verbose_history(data.get('historyVerbose'))
    with _GAMES_LOCK:
        if gid not in GAMES:
            return jsonify({'error': 'Unknown or expired game_id'}), 400
        owner = (GAMES[gid].get('account') or '')
        if owner:
            claimed = _normalize_account_key(data.get('username') or data.get('account'))
            if not claimed:
                return jsonify({'error': 'username required for this game'}), 400
            if claimed != owner:
                return jsonify({'error': 'Access denied'}), 403
        last_result = GAMES[gid].get('last_move_result')
        if _same_move_request(last_result, move_notation, color, request_ply):
            GAMES[gid]['active_since'] = time.time()
            dedup = {'move': last_result['move'], 'dedup': True}
            if last_result.get('from') and last_result.get('to'):
                dedup['from'] = last_result['from']
                dedup['to'] = last_result['to']
            return jsonify(dedup), 200
        multiple_games = len(GAMES) > 1
        force_pool_move = os.environ.get('TRIFANGX_FORCE_MOVE_POOL') == '1'
        dedicated_ok = os.environ.get('TRIFANGX_DISABLE_DEDICATED_WORKERS') != '1'
        # Dedicated worker holds canonical state in the child process — skip snapshot copy on /move
        # whenever we may use that path (single or multi game), so concurrent games do less work.
        if dedicated_ok and not force_pool_move:
            snap = None
        elif multiple_games:
            snap = _copy_engine_snapshot(GAMES[gid]['snapshot'])
        else:
            # Deep copy so a second overlapping /move cannot share the same dict while the first job runs.
            snap = _copy_engine_snapshot(GAMES[gid]['snapshot'])

    with _MOVE_JOBS_LOCK:
        prev_jid = _PENDING_MOVE_JOB_BY_GAME.get(gid)
        prev_rec = MOVE_JOBS.get(prev_jid) if prev_jid else None
        if prev_rec and prev_rec.get('status') == 'pending':
            if prev_rec.get('player_move') == move_notation and prev_rec.get('reply_color') == color:
                return jsonify({
                    'job_id': prev_jid,
                    'status': 'pending',
                    'poll': '/move_result/' + prev_jid,
                    'dedup': True,
                }), 202
            return jsonify({
                'error': (
                    'Engine is still calculating your previous move; wait for it to finish '
                    'before sending another.'
                ),
            }), 409

    if not _MOVE_BG_SEM.acquire(blocking=False):
        return jsonify({
            'error': 'Too many engine calculations in flight. Please retry in a moment.',
        }), 503

    # Single-game default: same 202 + thread as multi-game (short POST; client polls). Optional sync 200.
    if not multiple_games and os.environ.get('TRIFANGX_SYNC_MOVE_SINGLE') == '1':
        try:
            out_move, err_text = _execute_move_core(
                gid, snap, move_notation, color, client_history, client_history_verbose
            )
            if not err_text:
                _remember_completed_move_result(gid, move_notation, color, request_ply, out_move)
            if err_text:
                return jsonify({'error': err_text}), 500
            if isinstance(out_move, dict):
                return jsonify(out_move), 200
            return jsonify({'move': out_move}), 200
        finally:
            try:
                _MOVE_BG_SEM.release()
            except ValueError:
                pass

    job_id = str(uuid.uuid4())
    with _MOVE_JOBS_LOCK:
        prev_jid = _PENDING_MOVE_JOB_BY_GAME.get(gid)
        if prev_jid:
            prev_rec = MOVE_JOBS.get(prev_jid)
            if prev_rec and prev_rec.get('status') == 'pending':
                try:
                    _MOVE_BG_SEM.release()
                except ValueError:
                    pass
                if prev_rec.get('player_move') == move_notation and prev_rec.get('reply_color') == color:
                    return jsonify({
                        'job_id': prev_jid,
                        'status': 'pending',
                        'poll': '/move_result/' + prev_jid,
                        'dedup': True,
                    }), 202
                return jsonify({
                    'error': (
                        'Engine is still calculating your previous move; wait for it to finish '
                        'before sending another.'
                    ),
                }), 409
        MOVE_JOBS[job_id] = {
            'status': 'pending',
            'created': time.time(),
            'move': None,
            'error': None,
            'player_move': move_notation,
            'reply_color': color,
            'request_ply': request_ply,
        }
        _PENDING_MOVE_JOB_BY_GAME[gid] = job_id
    try:
        t = threading.Thread(
            target=_run_move_job,
            args=(job_id, gid, snap, move_notation, color, request_ply, client_history, client_history_verbose),
            daemon=True,
        )
        t.start()
    except Exception:
        _MOVE_BG_SEM.release()
        with _MOVE_JOBS_LOCK:
            MOVE_JOBS.pop(job_id, None)
            if _PENDING_MOVE_JOB_BY_GAME.get(gid) == job_id:
                _PENDING_MOVE_JOB_BY_GAME.pop(gid, None)
        return jsonify({'error': 'Failed to start engine job'}), 500

    return jsonify({
        'job_id': job_id,
        'status': 'pending',
        'poll': '/move_result/' + job_id,
    }), 202


@app.route('/move_result/<job_id>', methods=['GET'])
def move_result(job_id):
    """Poll for the result of a POST /move job (202 flow)."""
    if not job_id or not isinstance(job_id, str):
        return jsonify({'error': 'job_id required'}), 400
    with _MOVE_JOBS_LOCK:
        rec = MOVE_JOBS.get(job_id)
        if not rec:
            return jsonify({'status': 'gone', 'error': 'Unknown or expired job_id'}), 404
        st = rec['status']
        if st == 'pending':
            return jsonify({'status': 'pending'})
        if st == 'error':
            MOVE_JOBS.pop(job_id, None)
            return jsonify({'status': 'error', 'error': rec.get('error', 'unknown')}), 500
        MOVE_JOBS.pop(job_id, None)
        body = {'status': 'done', 'move': rec['move']}
        if rec.get('from') and rec.get('to'):
            body['from'] = rec['from']
            body['to'] = rec['to']
        return jsonify(body)

@app.route('/modifiers', methods=['POST', 'GET'])
def update_modifiers():
    """Update or retrieve scoring modifiers to adjust engine personality"""
    if request.method == 'GET':
        # Return current modifiers
        return jsonify(SCORING_MODIFIERS)

    # POST - update modifiers
    data = request.get_json()
    if not data:
        return jsonify({'error': 'No data provided'}), 400

    # Update any provided modifiers
    for key, value in data.items():
        if key in SCORING_MODIFIERS:
            try:
                SCORING_MODIFIERS[key] = float(value)
            except (ValueError, TypeError):
                return jsonify({'error': f'Invalid value for {key}: {value}'}), 400
        else:
            return jsonify({'error': f'Unknown modifier: {key}'}), 400

    # Modifiers affect evaluation; bump version and clear caches
    global SCORING_VERSION
    SCORING_VERSION += 1
    _restart_move_pool_after_modifier_change()
    _shutdown_all_dedicated_workers()
    with _GAMES_LOCK:
        for info in GAMES.values():
            d = info['snapshot']
            d['SCORING_MODIFIERS'] = dict(SCORING_MODIFIERS)
            d['SCORING_VERSION'] = SCORING_VERSION

    return jsonify({'message': 'Modifiers updated', 'modifiers': SCORING_MODIFIERS})

def evaluate_chunks(chunk):
    # Optimized: removed excessive printing for performance
    results = []
    for task in chunk:
        key, scoring, scoring_time = evaluate_white_task(task)
        if scoring is not None:
            results.append((key, scoring))
    return results


def evaluate_white_task(args):
    board, row, col, new_row, new_col, good_moves, piece, black_king_row, black_king_col, captured_piece, position_history = args
    scoring, scoring_time = evaluate_white(board, row, col, new_row, new_col, good_moves, {}, piece, black_king_row, black_king_col, captured_piece, position_history)
    if piece == '0-0-0':
        key = '0-0-0'
    elif piece == '0-0':
        key = '0-0'
    else:
        key = (row, col, new_row, new_col, piece)
    # Removed excessive printing for performance
    if scoring is not None:
        return key, scoring, scoring_time
    else:
        return None, None, None

def evaluate_white(board, from_row, from_col, to_row, to_col, good_moves, scores, piece, black_king_row, black_king_col, captured_piece, position_history):
    checkmate = False
    checkmate2 = False
    bad_checkmate = False
    stalemate = False
    scoring_time = 0
    if piece == '0-0':
        analyzed_move = format_debug_move(board, piece, from_row, from_col, to_row, to_col, captured_piece, 'b') if DEBUG_LOGS else None
        board[7][7] = '0'
        board[7][5] = 'r'
        board[7][6] = 'k'
        board[7][4] = '0'
        best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time = best_move_player(board)
        scoring_time += score_time
        if best_row == best_col == target_row == target_col == best_piece == captured == '1':
            checkmate = True
        if best_row == best_col == target_row == target_col == best_piece == captured == '2':
            bad_checkmate = True
            return -1000, scoring_time
        if not checkmate and not bad_checkmate:
            predicted_move_1 = format_debug_move(board, best_piece, best_row, best_col, target_row, target_col, board[target_row][target_col], 'w') if DEBUG_LOGS else None
            _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
            best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2, score_time = best_move2(board)
            scoring_time += score_time
            if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                checkmate2 = True
            if not checkmate2:
                predicted_move_2 = format_debug_move(board, best_piece2, best_row2, best_col2, target_row2, target_col2, board[target_row2][target_col2], 'b') if DEBUG_LOGS else None
                _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                current_score = score(board, 'w')
                log_move_analysis(analyzed_move, predicted_move_1, predicted_move_2, current_score, board)
                scoring_time += 0
                _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                scores['0-0'] = current_score
                board[7][6] = '0'
                board[7][4] = 'k'
                board[7][7] = 'r'
                board[7][5] = '0'
                checkmate = False
                checkmate2 = False
                black_king_row, black_king_col = find_king(board, 'b')
        elif checkmate:
            return 10000, scoring_time
            # #sys.exit() # Removed #sys.exit()
    elif piece == '0-0-0':
        analyzed_move = format_debug_move(board, piece, from_row, from_col, to_row, to_col, captured_piece, 'b') if DEBUG_LOGS else None
        board[7][0] = '0'
        board[7][3] = 'r'
        board[7][2] = 'k'
        board[7][4] = '0'
        best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time = best_move_player(board)
        scoring_time += score_time
        if best_row == best_col == target_row == target_col == best_piece == captured == '1':
            checkmate = True
        if best_row == best_col == target_row == target_col == best_piece == captured == '2':
            bad_checkmate = True
            return -1000, scoring_time
        if not checkmate and not bad_checkmate:
            predicted_move_1 = format_debug_move(board, best_piece, best_row, best_col, target_row, target_col, board[target_row][target_col], 'w') if DEBUG_LOGS else None
            _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
            best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2, score_time = best_move2(board)
            scoring_time += score_time
            if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                checkmate2 = True
            if not checkmate2:
                predicted_move_2 = format_debug_move(board, best_piece2, best_row2, best_col2, target_row2, target_col2, board[target_row2][target_col2], 'b') if DEBUG_LOGS else None
                _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                current_score = score(board, 'w')
                log_move_analysis(analyzed_move, predicted_move_1, predicted_move_2, current_score, board)
                _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                scores['0-0-0'] = current_score
                board[7][4] = 'k'
                board[7][2] = '0'
                board[7][0] = 'r'
                board[7][3] = '0'
                checkmate = False
                checkmate2 = False
                black_king_row, black_king_col = find_king(board, 'b')
        elif checkmate:
            return 10000, scoring_time
            # #sys.exit() # Removed #sys.exit()

    else:
        if piece in BLACK_PROMOTION_PIECES and to_row == 0:
            placed = piece
        elif piece == 'p' and to_row == 0:
            placed = 'q'
        elif piece in WHITE_PROMOTION_PIECES and to_row == 7:
            placed = piece
        elif piece == 'P' and to_row == 7:
            placed = 'Q'
        else:
            placed = piece
        analyzed_move = format_debug_move(board, placed, from_row, from_col, to_row, to_col, captured_piece, 'b') if DEBUG_LOGS else None
        board[from_row][from_col] = '0'
        board[to_row][to_col] = placed
        # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
        pos_hash = board_to_hash(board)
        position_history[pos_hash] += 1
        if position_history[pos_hash] >= 3:
            current_score = -0.25
            scores[(from_row, from_col, to_row, to_col, piece)] = current_score
        else:
            if piece == 'k':
                black_king_row, black_king_col = find_king(board, 'b')
            else:
                black_king_row, black_king_col = find_king(board, 'b')
            if not is_king_in_check(board, black_king_row, black_king_col, 'b'):

                best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time = best_move_player(board)
                scoring_time += score_time
                if draw:
                    current_score = -0.25
                    scores[(from_row, from_col, to_row, to_col, piece)] = current_score
                else:
                    if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                        white_king_row, white_king_col = find_king(board, 'w')
                        if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                            checkmate = True
                        else:
                            stalemate = True
                            current_score = -0.25
                            scores[(from_row, from_col, to_row, to_col, piece)] = current_score
                    elif best_row == best_col == target_row == target_col == best_piece == captured == '2':
                        bad_checkmate = True
                        return -1000, scoring_time
                    if not checkmate and not bad_checkmate and not stalemate:
                        predicted_move_1 = format_debug_move(board, best_piece, best_row, best_col, target_row, target_col, board[target_row][target_col], 'w') if DEBUG_LOGS else None
                        _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                        best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2, score_time = best_move2(board)
                        scoring_time += score_time
                        if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                            checkmate2 = True
                        if not checkmate2:
                            predicted_move_2 = format_debug_move(board, best_piece2, best_row2, best_col2, target_row2, target_col2, board[target_row2][target_col2], 'b') if DEBUG_LOGS else None
                            _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                            current_score = score(board, 'w')
                            scoring_time += 0
                            current_score = _apply_recapture_search_adjustment(
                                current_score, to_row, to_col, captured_piece, 'w'
                            )
                            for move in good_moves:
                                if (from_row, from_col, from_row, from_col, piece, '0') == move:
                                    current_score += 0.5
                            log_move_analysis(analyzed_move, predicted_move_1, predicted_move_2, current_score, board)
                            _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                            scores[(from_row, from_col, to_row, to_col, piece)] = current_score
                    elif checkmate:
                        return 10000, scoring_time
                        # #sys.exit() # Removed #sys.exit()
                    elif bad_checkmate:
                        current_score = -1000
                        scores[(from_row, from_col, to_row, to_col, piece)] = current_score
            else:
                return None, None
        board[from_row][from_col] = piece
        board[to_row][to_col] = captured_piece
        position_history[pos_hash] -= 1
        if piece == 'k':
            black_king_row, black_king_col = find_king(board, 'b')
    return current_score, scoring_time

# Cache piece values globally to avoid recreating dict every function call
PIECE_VALUES = {
    'p': 4, 'P': -4, 'n': 12, 'N': -12,
    'b': 12, 'B': -12, 'r': 20, 'R': -20,
    'q': 36, 'Q': -36, 'k': 1000, 'K': -1000
}

# Scoring modifiers - adjust these to change engine personality
SCORING_MODIFIERS = {
    "material": 1.25,
    "king_safety_b": 1.0,
    "king_safety_w": 1.0,
    "centralization_b": 1.0,
    "centralization_w": 1.0,
    "attack_b": 1.0,
    "attack_w": 1.0,
    "piece_activity_b": 1.0,
    "piece_activity_w": 1.0,
    "defense_b": 1.0,
    "defense_w": 1.0,
    "pawn_structure_b": 1.0,
    "pawn_structure_w": 1.0
}

# Position cache for memoization - avoid re-evaluating same positions

def board_to_hash(board):
    """Convert board to hashable tuple for caching"""
    return (
        tuple(board[0]), tuple(board[1]), tuple(board[2]), tuple(board[3]),
        tuple(board[4]), tuple(board[5]), tuple(board[6]), tuple(board[7])
    )

# -----------------------------------------------------------------------------
# Engine caches
# -----------------------------------------------------------------------------
# `score()` is called extremely frequently (directly and via best-move helpers).
# Caching it gives a large speedup for repeated positions during search/analysis.
#
# We include `castled` flags and a scoring version so cache entries remain valid
# when game state or SCORING_MODIFIERS change.
SCORING_VERSION = 0

# Pre-seed new-game snapshot for /start when _INLINE_ENGINE_LOCK is busy. Must run after
# SCORING_* exist: an earlier capture left None for those keys and _copy_engine_snapshot
# called dict(None), crashing import and preventing the server from starting.
_set_fresh_start_snapshot_template(_capture_engine_state_to_dict())

@lru_cache(maxsize=200_000)
def _score_cached(board_hash, turn, castled, castled_white, scoring_version):
    # IMPORTANT: many helper functions (eg `is_checkmate`) simulate moves by
    # mutating `board`. Our cache key uses an immutable tuple-of-tuples, but we
    # must evaluate on a mutable 8x8 list-of-lists.
    board = [list(r) for r in board_hash]
    return _score_uncached(board, turn, castled, castled_white)

def _clear_engine_caches():
    _score_cached.cache_clear()
    _is_king_in_check_cached.cache_clear()

# Cache for repeated "is king in check?" calls.
# This is safe because it depends only on board + king square + side.
@lru_cache(maxsize=300_000)
def _is_king_in_check_cached(board_hash, king_row, king_col, player):
    board = [list(r) for r in board_hash]
    return _is_king_in_check_uncached(board, king_row, king_col, player)

def evaluate_chunks_black(chunk):
    # Optimized: removed excessive printing for performance
    results = []
    for task in chunk:
        key, scoring, scoring_time = evaluate_black_task(task)
        if scoring is not None:
            results.append((key, scoring))
    return results


def evaluate_black_task(args):
    board, row, col, new_row, new_col, good_moves, piece, white_king_row, white_king_col, captured_piece, position_history = args
    scoring, scoring_time = evaluate_black(board, row, col, new_row, new_col, good_moves, {}, piece, white_king_row, white_king_col, captured_piece, position_history)
    if piece == '0-0-0':
        key = '0-0-0'
    elif piece == '0-0':
        key = '0-0'
    else:
        key = (row, col, new_row, new_col, piece)
    # Removed excessive printing for performance
    if scoring is not None:
        return key, scoring, scoring_time
    else:
        return None, None, None

def evaluate_black(board, from_row, from_col, to_row, to_col, good_moves, scores, piece, white_king_row, white_king_col, captured_piece, position_history):
    checkmate = False
    checkmate2 = False
    bad_checkmate = False
    stalemate = False
    scoring_time = 0
    if piece == '0-0':
        analyzed_move = format_debug_move(board, piece, from_row, from_col, to_row, to_col, captured_piece, 'w') if DEBUG_LOGS else None
        # Removed print for performance in parallel processing
        board[0][7] = '0'
        board[0][5] = 'R'
        board[0][6] = 'K'
        board[0][4] = '0'
        best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
        if best_row == best_col == target_row == target_col == best_piece == captured == '1':
            checkmate = True
        if best_row == best_col == target_row == target_col == best_piece == captured == '2':
            bad_checkmate = True
            return 1000, scoring_time
        if not checkmate and not bad_checkmate:
            predicted_move_1 = format_debug_move(board, best_piece, best_row, best_col, target_row, target_col, board[target_row][target_col], 'b') if DEBUG_LOGS else None
            _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
            best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
            if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                checkmate2 = True
            if not checkmate2:
                predicted_move_2 = format_debug_move(board, best_piece2, best_row2, best_col2, target_row2, target_col2, board[target_row2][target_col2], 'w') if DEBUG_LOGS else None
                _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                current_score = score(board, 'b')
                log_move_analysis(analyzed_move, predicted_move_1, predicted_move_2, current_score, board)
                _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                scores['0-0'] = current_score
                board[0][6] = '0'
                board[0][4] = 'K'
                board[0][7] = 'R'
                board[0][5] = '0'
                checkmate = False
                checkmate2 = False
                white_king_row, white_king_col = find_king(board, 'w')
        elif checkmate:
            return -10000, scoring_time
            # #sys.exit() # Removed #sys.exit()
    elif piece == '0-0-0':
        analyzed_move = format_debug_move(board, piece, from_row, from_col, to_row, to_col, captured_piece, 'w') if DEBUG_LOGS else None
        # Removed print for performance in parallel processing
        board[0][0] = '0'
        board[0][3] = 'R'
        board[0][2] = 'K'
        board[0][4] = '0'
        best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
        if best_row == best_col == target_row == target_col == best_piece == captured == '1':
            checkmate = True
        if best_row == best_col == target_row == target_col == best_piece == captured == '2':
            bad_checkmate = True
            return 1000, scoring_time
        if not checkmate and not bad_checkmate:
            predicted_move_1 = format_debug_move(board, best_piece, best_row, best_col, target_row, target_col, board[target_row][target_col], 'b') if DEBUG_LOGS else None
            _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
            best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
            if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                checkmate2 = True
            if not checkmate2:
                predicted_move_2 = format_debug_move(board, best_piece2, best_row2, best_col2, target_row2, target_col2, board[target_row2][target_col2], 'w') if DEBUG_LOGS else None
                _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                current_score = score(board, 'b')
                log_move_analysis(analyzed_move, predicted_move_1, predicted_move_2, current_score, board)
                _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                scores['0-0-0'] = current_score
                board[0][4] = 'K'
                board[0][2] = '0'
                board[0][0] = 'R'
                board[0][3] = '0'
                checkmate = False
                checkmate2 = False
                white_king_row, white_king_col = find_king(board, 'w')
        elif checkmate:
            return -10000, scoring_time
            # #sys.exit() # Removed #sys.exit()

    else:
        if piece in WHITE_PROMOTION_PIECES and to_row == 7:
            placed = piece
        elif piece == 'P' and to_row == 7:
            placed = 'Q'
        elif piece in BLACK_PROMOTION_PIECES and to_row == 0:
            placed = piece
        elif piece == 'p' and to_row == 0:
            placed = 'q'
        else:
            placed = piece
        analyzed_move = format_debug_move(board, placed, from_row, from_col, to_row, to_col, captured_piece, 'w') if DEBUG_LOGS else None
        board[from_row][from_col] = '0'
        board[to_row][to_col] = placed
        # Removed print_piece_move for performance in parallel processing
        # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
        pos_hash = board_to_hash(board)
        position_history[pos_hash] += 1
        if position_history[pos_hash] >= 3:
            current_score = 0.25
            # Removed print for performance
            scores[(from_row, from_col, to_row, to_col, piece)] = current_score
        else:
            if piece == 'K':
                white_king_row, white_king_col = find_king(board, 'w')
            else:
                white_king_row, white_king_col = find_king(board, 'w')
            if not is_king_in_check(board, white_king_row, white_king_col, 'w'):

                best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                if draw:
                    current_score = 0.25
                    # Removed print for performance
                    scores[(from_row, from_col, to_row, to_col, piece)] = current_score
                else:
                    if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                        black_king_row, black_king_col = find_king(board, 'b')
                        if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                            checkmate = True
                        else:
                            stalemate = True
                            current_score = 0.25
                            # Removed print for performance
                            scores[(from_row, from_col, to_row, to_col, piece)] = current_score
                    elif best_row == best_col == target_row == target_col == best_piece == captured == '2':
                        bad_checkmate = True
                        return 1000, scoring_time
                    if not checkmate and not bad_checkmate and not stalemate:
                        predicted_move_1 = format_debug_move(board, best_piece, best_row, best_col, target_row, target_col, board[target_row][target_col], 'b') if DEBUG_LOGS else None
                        _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                        best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                        if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                            checkmate2 = True
                        if not checkmate2:
                            predicted_move_2 = format_debug_move(board, best_piece2, best_row2, best_col2, target_row2, target_col2, board[target_row2][target_col2], 'w') if DEBUG_LOGS else None
                            _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                            current_score = score(board, 'b')
                            current_score = _apply_recapture_search_adjustment(
                                current_score, to_row, to_col, captured_piece, 'b'
                            )
                            for move in good_moves:
                                if (from_row, from_col, from_row, from_col, piece, '0') == move:
                                    current_score -= 0.5
                            log_move_analysis(analyzed_move, predicted_move_1, predicted_move_2, current_score, board)
                            _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                            scores[(from_row, from_col, to_row, to_col, piece)] = current_score
                    elif checkmate:
                        return -10000, scoring_time
                        # #sys.exit() # Removed #sys.exit()
                    elif bad_checkmate:
                        current_score = 1000
                        scores[(from_row, from_col, to_row, to_col, piece)] = current_score
            else:
                return None, None
        board[from_row][from_col] = piece
        board[to_row][to_col] = captured_piece
        position_history[pos_hash] -= 1
        if piece == 'K':
            white_king_row, white_king_col = find_king(board, 'w')
    return current_score, scoring_time

def evaluate_for_modifiers(board, SCORING_MODIFIERS):
    pass  # Empty function - removed print for performance

# NOTE: `_score_uncached` is the original (expensive) implementation. A cached
# wrapper `score()` is defined right after it.

def _best_one_move_capture_value(board, row, col, piece, side_to_move, stats, require_protected, own_piece=False):
    """Largest material value for one capture this piece can make on the next move."""
    if own_piece:
        if side_to_move == 'b' and piece in {'n', 'b', 'r', 'q'}:
            attacker_color = 'b'
        elif side_to_move == 'w' and piece in {'N', 'B', 'R', 'Q'}:
            attacker_color = 'w'
        else:
            return 0
    elif side_to_move == 'b' and piece in {'N', 'B', 'R', 'Q'}:
        attacker_color = 'w'
    elif side_to_move == 'w' and piece in {'n', 'b', 'r', 'q'}:
        attacker_color = 'b'
    else:
        return 0

    protected = is_protected(board, row, col, attacker_color)
    if require_protected and not protected:
        return 0
    if not require_protected and protected:
        return 0

    best = 0
    if attacker_color == 'w':
        for direction in WHITE_PAWN_CAPTURE_DELTAS:
            new_row = row + direction[0]
            new_col = col + direction[1]
            if 0 <= new_row < 8 and 0 <= new_col < 8 and board[new_row][new_col] == 'p':
                if piece == 'Q':
                    best = max(best, 34)
                elif piece == 'R':
                    best = max(best, 18)
                else:
                    best = max(best, 10)
        if piece in {'R', 'Q'}:
            for direction in KNIGHT_DELTAS:
                new_row = row + direction[0]
                new_col = col + direction[1]
                if 0 <= new_row < 8 and 0 <= new_col < 8:
                    target = board[new_row][new_col]
                    if piece == 'Q' and target == 'n':
                        best = max(best, 30)
                    elif piece == 'R' and target == 'n':
                        best = max(best, 13)
            for direction in BISHOP_DELTAS:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if not (0 <= new_row < 8 and 0 <= new_col < 8):
                        break
                    target = board[new_row][new_col]
                    if piece == 'Q' and target == 'b':
                        best = max(best, 30)
                    elif piece == 'R' and target == 'b':
                        best = max(best, 13)
                    if target != '0':
                        break
        if piece == 'Q':
            for direction in ROOK_DELTAS:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if not (0 <= new_row < 8 and 0 <= new_col < 8):
                        break
                    if board[new_row][new_col] == 'r':
                        best = max(best, 18)
                    if board[new_row][new_col] != '0':
                        break
    else:
        for direction in BLACK_PAWN_CAPTURE_DELTAS:
            new_row = row + direction[0]
            new_col = col + direction[1]
            if 0 <= new_row < 8 and 0 <= new_col < 8 and board[new_row][new_col] == 'P':
                if piece == 'q' and not stats["pawn_take_queen"]:
                    best = max(best, 34)
                elif piece == 'r':
                    best = max(best, 18)
                elif piece in {'n', 'b'}:
                    best = max(best, 10)
        if piece in {'r', 'q'}:
            for direction in KNIGHT_DELTAS:
                new_row = row + direction[0]
                new_col = col + direction[1]
                if 0 <= new_row < 8 and 0 <= new_col < 8:
                    target = board[new_row][new_col]
                    if piece == 'q' and target == 'N':
                        best = max(best, 30)
                    elif piece == 'r' and target == 'N':
                        best = max(best, 13)
            for direction in BISHOP_DELTAS:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if not (0 <= new_row < 8 and 0 <= new_col < 8):
                        break
                    target = board[new_row][new_col]
                    if piece == 'q' and target == 'B':
                        best = max(best, 30)
                    elif piece == 'r' and target == 'B':
                        best = max(best, 13)
                    if target != '0':
                        break
        if piece == 'q':
            for direction in ROOK_DELTAS:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if not (0 <= new_row < 8 and 0 <= new_col < 8):
                        break
                    if board[new_row][new_col] == 'R':
                        best = max(best, 18)
                    if board[new_row][new_col] != '0':
                        break
        if piece == 'q' and best >= 34 and not stats["pawn_take_queen"]:
            stats["pawn_take_queen"] = True
    return best

def _best_protected_capture_adjustment(board, row, col, piece, side_to_move, stats):
    """Largest one-move protected-capture threat for this piece (only one capture per turn)."""
    best = _best_one_move_capture_value(board, row, col, piece, side_to_move, stats, require_protected=True)
    if not best:
        return 0
    mod = SCORING_MODIFIERS["material"]
    if side_to_move == 'b':
        return best * mod
    return -(best * mod)

def _best_unprotected_capture_adjustment(board, row, col, piece, side_to_move, stats):
    """Largest one-move unprotected-capture threat for this piece (only one capture per turn)."""
    best = _best_one_move_capture_value(
        board, row, col, piece, side_to_move, stats, require_protected=False, own_piece=True
    )
    if not best:
        return 0
    mod = SCORING_MODIFIERS["material"]
    if side_to_move == 'b':
        return best * mod
    return -(best * mod)

def _score_uncached(board, turn, castled, castled_white):

    # Early checkmate return
    w_kr = w_kc = b_kr = b_kc = -1
    for _r in range(8):
        row_data = board[_r]
        for _c in range(8):
            p = row_data[_c]
            if p == 'K':
                w_kr, w_kc = _r, _c
            elif p == 'k':
                b_kr, b_kc = _r, _c
    if turn == 'b' and is_king_in_check(board, b_kr, b_kc, 'b') and is_checkmate(board, 'b'):
        return -1000
    if turn == 'w' and is_king_in_check(board, w_kr, w_kc, 'w') and is_checkmate(board, 'w'):
        return 1000

    # Local variables for stats (faster than dict lookups)
    score = material_score = non_pawn_pieces = pieces = 0
    white_pieces = black_pieces = white_pawns = black_pawns = 0
    white_bishops = black_bishops = white_knights = black_knights = 0
    white_rooks = black_rooks = white_queens = black_queens = 0
    white_light_squared_bishop = white_dark_squared_bishop = False
    black_light_squared_bishop = black_dark_squared_bishop = False
    fake_castled = fake_castled_white = False
    edge_up_white_king = edge_down_white_king = edge_left_white_king = edge_right_white_king = False
    edge_up_black_king = edge_down_black_king = edge_left_black_king = edge_right_black_king = False
    developement = opening = middlegame = endgame = False
    pawn_take_queen = rook_open_file = rook_open_file_black = False
    rook_7th_rank = rook_7th_rank_black = rook_placed_row = rook_placed_col = False
    rook_placed_row_white = rook_placed_col_white = False
    key_squares = []
    # Store piece positions for second pass
    piece_positions = []

    # Single pass: count pieces, calculate material, gather positions
    # Cache board[row] to avoid repeated indexing in inner loop
    for row in range(8):
        row_data = board[row]
        for col in range(8):
            piece = row_data[col]
            if piece == '0': continue
            pieces += 1
            material_score += PIECE_VALUES[piece] if piece in PIECE_VALUES else 0
            piece_positions.append((row, col, piece))

            # Count pieces based on type
            if piece == 'p':
                black_pawns += 1
                black_pieces += 1
            elif piece == 'P':
                white_pawns += 1
                white_pieces += 1
            elif piece == 'b':
                black_bishops += 1
                non_pawn_pieces += 1
                black_pieces += 1
                if (row + col) & 1 == 0:
                    black_light_squared_bishop = True
                else:
                    black_dark_squared_bishop = True
            elif piece == 'B':
                white_bishops += 1
                non_pawn_pieces += 1
                white_pieces += 1
                if (row + col) & 1 == 0:
                    white_light_squared_bishop = True
                else:
                    white_dark_squared_bishop = True
            elif piece == 'n':
                black_knights += 1
                non_pawn_pieces += 1
                black_pieces += 1
            elif piece == 'N':
                white_knights += 1
                non_pawn_pieces += 1
                white_pieces += 1
            elif piece == 'r':
                black_rooks += 1
                non_pawn_pieces += 1
                black_pieces += 1
            elif piece == 'R':
                white_rooks += 1
                non_pawn_pieces += 1
                white_pieces += 1
            elif piece == 'q':
                black_queens += 1
                non_pawn_pieces += 1
                black_pieces += 1
            elif piece == 'Q':
                white_queens += 1
                non_pawn_pieces += 1
                white_pieces += 1
            elif piece == 'k':
                black_pieces += 1
                edge_up_black_king = row == 0
                edge_down_black_king = row == 7
                edge_left_black_king = col == 0
                edge_right_black_king = col == 7
                if row == 7:
                    if col == 6 and board[7][5] == 'r': fake_castled = True
                    elif col == 2 and board[7][3] == 'r': fake_castled = True
                if castled or fake_castled: score += 1
            elif piece == 'K':
                white_pieces += 1
                edge_up_white_king = row == 0
                edge_down_white_king = row == 7
                edge_left_white_king = col == 0
                edge_right_white_king = col == 7
                if row == 0:
                    if col == 6 and board[0][5] == 'r': fake_castled_white = True
                    elif col == 2 and board[0][3] == 'r': fake_castled_white = True
                if castled_white or fake_castled_white: score -= 1

    # Game phase detection (only check once at end)
    # Count developed pieces (knights and bishops moved from starting squares)
    developed_count = 0
    development_squares = [(0, 1), (0, 2), (0, 5), (0, 6), (7, 1), (7, 2), (7, 5), (7, 6)]
    for row, col in development_squares:
        if board[row][col] == '0':
            developed_count += 1

    # Consider development complete if 6+ out of 8 pieces are developed (less strict)
    if developed_count >= 6:
        developement = True

    # Check if queens are still on board
    queens_on_board = (white_queens > 0) and (black_queens > 0)
    any_queen_on_board = (white_queens > 0) or (black_queens > 0)

    # Check castling status
    has_castled = castled or fake_castled or castled_white or fake_castled_white
    can_castle = _can_still_castle(board, 'b')
    can_castle_white = _can_still_castle(board, 'w')

    # More accurate game phase detection using multiple factors
    # Endgame conditions (highest priority):
    # 1. Very low material (< 12 pieces) - clear endgame
    # 2. Queens traded AND low material (< 18 pieces) - likely endgame
    # 3. Very few non-pawn pieces (< 5) - endgame structure
    if pieces < 12:
        endgame = True
        opening_weight = 0.0
        middlegame_weight = 0.0
        endgame_weight = 1.0
    elif not queens_on_board and pieces < 18:
        # Queens traded and material reduced - likely endgame
        endgame = True
        opening_weight = 0.0
        middlegame_weight = 0.0
        endgame_weight = 1.0
    elif non_pawn_pieces < 5:
        # Very few pieces left - endgame structure
        endgame = True
        opening_weight = 0.0
        middlegame_weight = 0.0
        endgame_weight = 1.0
    # Middlegame conditions:
    # 1. Pieces developed AND (castling occurred OR queens still on board)
    # 2. Castling occurred AND reasonable material (> 20 pieces)
    # 3. Most pieces developed (> 5) AND queens on board AND good material
    elif (developement and (has_castled or queens_on_board)) or \
         (has_castled and pieces > 20) or \
         (developed_count >= 5 and queens_on_board and pieces > 22):
        middlegame = True
        opening_weight = 0.3  # Keep some opening principles
        middlegame_weight = 1.0
        endgame_weight = 0.0
    # Opening: everything else (early game, pieces not developed, etc.)
    else:
        opening = True
        opening_weight = 1.0
        middlegame_weight = 0.0
        endgame_weight = 0.0

    # Rebuild stats dict for piece scoring functions
    stats = {
        "non_pawn_pieces": non_pawn_pieces, "white_pieces": white_pieces, "black_pieces": black_pieces,
        "white_pawns": white_pawns, "black_pawns": black_pawns, "white_bishops": white_bishops,
        "black_bishops": black_bishops, "white_knights": white_knights, "black_knights": black_knights,
        "white_rooks": white_rooks, "black_rooks": black_rooks, "white_queens": white_queens,
        "black_queens": black_queens, "white_light_squared_bishop": white_light_squared_bishop,
        "white_dark_squared_bishop": white_dark_squared_bishop, "black_light_squared_bishop": black_light_squared_bishop,
        "black_dark_squared_bishop": black_dark_squared_bishop, "fake_castled": fake_castled,
        "fake_castled_white": fake_castled_white, "can_castle": can_castle,
        "can_castle_white": can_castle_white, "castled": castled, "castled_white": castled_white,
        "edge_up_white_king": edge_up_white_king,
        "edge_down_white_king": edge_down_white_king, "edge_left_white_king": edge_left_white_king,
        "edge_right_white_king": edge_right_white_king, "edge_up_black_king": edge_up_black_king,
        "edge_down_black_king": edge_down_black_king, "edge_left_black_king": edge_left_black_king,
        "edge_right_black_king": edge_right_black_king, "white_king_row": w_kr, "white_king_col": w_kc,
        "black_king_row": b_kr, "black_king_col": b_kc, "developement": developement,
        "opening": opening, "middlegame": middlegame, "endgame": endgame,
        "opening_weight": opening_weight, "middlegame_weight": middlegame_weight, "endgame_weight": endgame_weight,
        "pawn_take_queen": pawn_take_queen, "rook_open_file": rook_open_file,
        "rook_open_file_black": rook_open_file_black, "rook_7th_rank": rook_7th_rank,
        "rook_7th_rank_black": rook_7th_rank_black, "rook_placed_row": rook_placed_row,
        "rook_placed_col": rook_placed_col, "rook_placed_row_white": rook_placed_row_white,
        "rook_placed_col_white": rook_placed_col_white, "key_squares": key_squares
    }
    stats["key_squares"] = set_key_squares(board)
    score += material_score * SCORING_MODIFIERS["material"]
    if not endgame:
        score += score_holes(board, stats, w_kr, w_kc, b_kr, b_kc)
    if material_score >= 8:
        score -= (non_pawn_pieces / 4)
    elif material_score <= -8:
        score += (non_pawn_pieces / 4)

    # Second pass: detailed piece evaluation using stored positions
    for row, col, piece in piece_positions:
        add_score = 0

        if piece == 'p':
            add_score = score_pawn(board, row, col, 'b', stats)
        elif piece == 'P':
            add_score = score_pawn(board, row, col, 'w', stats)
        elif piece == 'n':
            add_score = score_knight(board, row, col, 'b', stats)
        elif piece == 'N':
            add_score = score_knight(board, row, col, 'w', stats)
        elif piece == 'b':
            add_score = score_bishop(board, row, col, 'b', stats)
        elif piece == 'B':
            add_score = score_bishop(board, row, col, 'w', stats)
        elif piece == 'r':
            add_score, stats = score_rook(board, row, col, 'b', stats)
        elif piece == 'R':
            add_score, stats = score_rook(board, row, col, 'w', stats)
        elif piece == 'q':
            add_score = score_queen(board, row, col, 'b', stats)
        elif piece == 'Q':
            add_score = score_queen(board, row, col, 'w', stats)
        elif piece == 'k':
            add_score = score_king(board, row, col, 'b', stats)
        elif piece == 'K':
            add_score = score_king(board, row, col, 'w', stats)

        score += add_score

        VALUES_white = {
            'n': -12, 'b': -12, 'r': -20, 'q': -36, 'p': -4,
        }

        VALUES_black = {
            'N': 12, 'B': 12, 'R': 20, 'Q': 36, 'P': 4
        }

        if (piece in VALUES_white and turn == 'w') or (piece in VALUES_black and turn == 'b'):
              protected_color = 'w' if piece.isupper() else 'b'
              threatened_color = 'b' if piece.isupper() else 'w'
              threatened_by_enemy = is_protected(board, row, col, threatened_color)
              if threatened_by_enemy:
                  not_protected_by_ally = is_protected(board, row, col, protected_color)
                  if not not_protected_by_ally:
                      if piece.isupper():
                          score += VALUES_black[piece] * SCORING_MODIFIERS["material"]
                      else:
                          score += VALUES_white[piece] * SCORING_MODIFIERS["material"]

        score += _best_protected_capture_adjustment(board, row, col, piece, turn, stats)
        score += _best_unprotected_capture_adjustment(board, row, col, piece, turn, stats)
    return round(score/5, 2)

def score(board, turn):
    """Cached score wrapper.

    This keeps the public `score(board, turn)` API unchanged while avoiding
    repeated evaluation of identical positions.
    """
    # These globals are part of the evaluation (castling heuristics).
    global castled, castled_white, SCORING_VERSION
    return _score_cached(board_to_hash(board), turn, castled, castled_white, SCORING_VERSION)

def is_light_square(row, col):
    return (row + col) % 2 == 0

def pos_to_indices_col(pos):
    col = ord(pos[0]) - ord('a')
    return col

def indices_to_pos_col(col):
    col_pos = chr(col + ord('a'))
    return col_pos

def indices_to_pos_row(row):
    return str(row + 1)

def find_king(board, king_color):
    king_symbol = 'K' if king_color == 'w' else 'k'
    for row in range(8):
        row_data = board[row]
        for col in range(8):
            if row_data[col] == king_symbol:
                return row, col
    print_board(board)
    return None

def check_defenders_lower(board, row, col):
    defenders = 0
    directions = ROOK_DELTAS
    for direction in directions:
        for i in range(1, 8):
            new_row = row + i * direction[0]
            new_col = col + i * direction[1]
            if 0 <= new_row < 8 and 0 <= new_col < 8:
                if board[new_row][new_col] in ROOK_QUEEN_B:
                    if not is_pinned_to_king(board, new_row, new_col, 'b'):
                      defenders += 1
                if board[new_row][new_col] not in RQ_OR_EMPTY:
                    break
            else:
                break

    directions = BISHOP_DELTAS
    for direction in directions:
        for i in range(1, 8):
            new_row = row + i * direction[0]
            new_col = col + i * direction[1]
            if 0 <= new_row < 8 and 0 <= new_col < 8:
                if board[new_row][new_col] in BISHOP_QUEEN_B:
                    if not is_pinned_to_king(board, new_row, new_col, 'b'):
                      defenders += 1
                if board[new_row][new_col] not in BQ_OR_EMPTY:
                    break
            else:
                break

    directions = KNIGHT_DELTAS
    for direction in directions:
        new_row = row + direction[0]
        new_col = col + direction[1]
        if 0 <= new_row < 8 and 0 <= new_col < 8:
            if board[new_row][new_col] == 'n':
                if not is_pinned_to_king(board, new_row, new_col, 'b'):
                  defenders += 1

    pawn_attacks = [(1, 1), (1, -1)]
    for attack in pawn_attacks:
        new_row = row + attack[0]
        new_col = col + attack[1]
        if 0 <= new_row < 8 and 0 <= new_col < 8:
            if board[new_row][new_col] == 'p':
                defenders += 1
    directions = QUEEN_DELTAS
    for direction in directions:
        new_row = row + direction[0]
        new_col = col + direction[1]
        if 0 <= new_row < 8 and 0 <= new_col < 8:
            if board[new_row][new_col] == 'k':
                defenders += 1

    return defenders

def check_defenders_upper(board, row, col):
    defenders = 0
    directions = ROOK_DELTAS
    for direction in directions:
        for i in range(1, 8):
            new_row = row + i * direction[0]
            new_col = col + i * direction[1]
            if 0 <= new_row < 8 and 0 <= new_col < 8:
                if board[new_row][new_col] in ROOK_QUEEN_W:
                    if not is_pinned_to_king(board, new_row, new_col, 'w'):
                      defenders += 1
                if board[new_row][new_col] not in RQ_OR_EMPTY:
                    break
            else:
                break

    directions = BISHOP_DELTAS
    for direction in directions:
        for i in range(1, 8):
            new_row = row + i * direction[0]
            new_col = col + i * direction[1]
            if 0 <= new_row < 8 and 0 <= new_col < 8:
                if board[new_row][new_col] in BISHOP_QUEEN_W:
                    if not is_pinned_to_king(board, new_row, new_col, 'w'):
                      defenders += 1
                if board[new_row][new_col] not in BQ_OR_EMPTY:
                    break
            else:
                break

    directions = KNIGHT_DELTAS
    for direction in directions:
        new_row = row + direction[0]
        new_col = col + direction[1]
        if 0 <= new_row < 8 and 0 <= new_col < 8:
            if board[new_row][new_col] == 'N':
                if not is_pinned_to_king(board, new_row, new_col, 'w'):
                    defenders += 1

    pawn_attacks = [(-1, 1), (-1, -1)]
    for attack in pawn_attacks:
        new_row = row + attack[0]
        new_col = col + attack[1]
        if 0 <= new_row < 8 and 0 <= new_col < 8:
            if board[new_row][new_col] == 'P':
                defenders += 1
    directions = QUEEN_DELTAS
    for direction in directions:
        new_row = row + direction[0]
        new_col = col + direction[1]
        if 0 <= new_row < 8 and 0 <= new_col < 8:
            if board[new_row][new_col] == 'K':
                defenders += 1
    return defenders

def open_file(board, col, turn):
    if turn == 'w':
        for row in range(8):
            if board[row][col] == 'P':
                return False
    elif turn == 'b':
        for row in range(8):
            if board[row][col] == 'p':
                return False
    return True

def convert_long_move(move):
    if move[2] == move[4]:
        return (move[:2] + move[3:])
    elif move[1] == move[3]:
        return (move[:1] + move[2:])
    else:
        return (move[:2] + move[3:])

def score_holes(board, stats, white_king_row=None, white_king_col=None, black_king_row=None, black_king_col=None):
    score = 0
    # Use provided king positions if available, otherwise find them
    if white_king_row is None or white_king_col is None:
        white_king_row, white_king_col = find_king(board, 'w')
    if black_king_row is None or black_king_col is None:
        black_king_row, black_king_col = find_king(board, 'b')

    # Pre-compute modifier products to avoid repeated multiplications
    psb_db = SCORING_MODIFIERS["pawn_structure_b"]# * SCORING_MODIFIERS["defense_b"]
    psw_dw = SCORING_MODIFIERS["pawn_structure_w"]# * SCORING_MODIFIERS["defense_w"]

    for col in range(8):
        if not is_protected_pawn(board, 5, col, 'p') and board[5][col] in {'0', 'P', 'N', 'B'}:
            if black_king_col not in {3, 4} and col in {black_king_col, black_king_col+1, black_king_col-1}:
                score -= 0.75 * psb_db
            else:
                score -= 0.3 * psb_db
            if is_protected_pawn(board, 5, col, 'P'):
                score -= 0.5 * psb_db
                if board[5][col] == 'P':
                    score -= 0.6 * psb_db
                if board[5][col] == 'N':
                    if col in {2, 3, 4, 5}:
                        score -= 0.8 * psb_db
                    elif col in {1, 6}:
                        score -= 0.4 * psb_db
                if board[5][col] == 'B':
                    if col in {2, 3, 4, 5}:
                        score -= 0.4 * psb_db
                    else:
                        score -= 0.2 * psb_db
            else:
                if board[5][col] == 'N':
                    if col in {2, 3, 4, 5}:
                        score -= 0.5 * psb_db
                    elif col in {1, 6}:
                        score -= 0.25 * psb_db
                if board[5][col] == 'B':
                    if col in {2, 3, 4, 5}:
                        score -= 0.25 * psb_db
                    else:
                        score -= 0.13
        if not is_protected_pawn(board, 4, col, 'p') and board[4][col] == '0':
            if col != 7 and board[6][col+1] != 'p':
                if col != 0  and board[6][col-1] != 'p':
                    if black_king_col not in {3, 4} and col in {black_king_col, black_king_col+1, black_king_col-1}:
                        score -= 0.75 * psb_db
                    else:
                        score -= 0.3 * psb_db
                    if is_protected_pawn(board, 4, col, 'P'):
                        score -= 0.5 * psb_db
                        if board[4][col] == 'P':
                            score -= 0.6 * psb_db
                        if board[4][col] == 'N':
                            if col in {2, 3, 4, 5}:
                                score -= 0.8 * psb_db
                            elif col in {1, 6}:
                                score -= 0.4 * psb_db
                        elif board[4][col] == 'B':
                            if col in {2, 3, 4, 5}:
                                score -= 0.4 * psb_db
                            else:
                                score -= 0.2 * psb_db
                    else:
                        if board[4][col] == 'N':
                            if col in {2, 3, 4, 5}:
                                score -= 0.5 * psb_db
                            elif col in {1, 6}:
                                score -= 0.25 * psb_db
                        elif board[4][col] == 'B':
                            if col in {2, 3, 4, 5}:
                                score -= 0.25 * psb_db
                            else:
                                score -= 0.13 * psb_db
        if not is_protected_pawn(board, 2, col, 'P') and board[2][col] == '0':
            if white_king_col not in {3, 4} and col in {white_king_col, white_king_col+1, white_king_col-1}:
                score += 0.75 * psw_dw
            else:
                score += 0.3 * psw_dw
            if is_protected_pawn(board, 2, col, 'p'):
                if board[2][col] == 'p':
                    score += 0.6 * psw_dw
                score += 0.5
                if board[2][col] == 'n':
                    if col in {2, 3, 4, 5}:
                        score += 0.8 * psw_dw
                    elif col in {1, 6}:
                        score += 0.4 * psw_dw
                elif board[2][col] == 'b':
                    if col in {2, 3, 4, 5}:
                        score += 0.4 * psw_dw
                    else:
                        score += 0.2 * psw_dw
            else:
                if board[2][col] == 'n':
                    if col in {2, 3, 4, 5}:
                        score += 0.5 * psw_dw
                    elif col in {1, 6}:
                        score += 0.25 * psw_dw
                elif board[2][col] == 'b':
                    if col in {2, 3, 4, 5}:
                        score += 0.25 * psw_dw
                    else:
                        score += 0.13 * psw_dw
        if not is_protected_pawn(board, 3, col, 'P') and board[3][col] == '0':
            if col != 7 and board[1][col+1] != 'P':
                if col != 0 and board[1][col-1] != 'P':
                    if white_king_col not in {3, 4} and col in {white_king_col, white_king_col+1, white_king_col-1}:
                        score += 0.75 * psw_dw
                    else:
                        score += 0.3 * psw_dw
                    if is_protected_pawn(board, 3, col, 'p'):
                        score += 0.5 * psw_dw
                        if board[3][col] == 'p':
                            score += 0.6 * psw_dw
                        if board[3][col] == 'n':
                            if col in {2, 3, 4, 5}:
                                score += 0.8 * psw_dw
                            elif col in {1, 6}:
                                score += 0.4 * psw_dw
                        elif board[3][col] == 'b':
                            if col in {2, 3, 4, 5}:
                                score += 0.4 * psw_dw
                            else:
                                score += 0.2 * psw_dw
                    else:
                        if board[3][col] == 'n':
                            if col in {2, 3, 4, 5}:
                                score += 0.5 * psw_dw
                            elif col in {1, 6}:
                                score += 0.25 * psw_dw
                        elif board[3][col] == 'b':
                            if col in {2, 3, 4, 5}:
                                score += 0.25 * psw_dw
                            else:
                                score += 0.13 * psw_dw

    return score

def score_pawn_structure(board, stats):
    black_space = 0
    white_space = 0
    pawn_board = board
    for row in range(8):
        for col in range(8):
            if col in {0, 1, 6, 7} or pawn_board[row][col] not in {'p', 'P', '0'}:
                pawn_board[row][col] = '0'
    if stats["white_pawns"] == stats["black_pawns"]:
        for row in range(8):
            for col in range(8):
                if board[row][col] == 'p':
                    black_space += 7 - row
                if board[row][col] == 'P':
                    white_space += row
    pawn_structure_score += black_space/5
    pawnstructure_score -= white_space/5
    pawn_structure_1 = [
        ['0', '0', '0', '0', '0', '0', '0', '0'],
        ['0', '0', 'p', '0', '0', 'p', '0', '0'],
        ['0', '0', '0', '0', 'p', '0', '0', '0'],
        ['0', '0', '0', 'p', 'P', '0', '0', '0'],
        ['0', '0', '0', 'P', '0', 'P', '0', '0'],
        ['0', '0', '0', '0', '0', '0', '0', '0'],
        ['0', '0', 'P', '0', '0', '0', '0', '0'],
        ['0', '0', '0', '0', '0', '0', '0', '0']
    ]
    if pawn_board == pawn_structure_1:
        pawn_structure_score -= 0.5
    return pawn_structure_score

def convert_to_long_algebraic(move, board, color):
    piece_letter = move[0]
    disambig_file = move[1]
    target_square = move[2:]

    target_row, target_col = pos_to_indices(target_square)

    direction = -1 if color == 'w' else 1
    candidate_piece = piece_letter.lower() if color == 'w' else piece_letter.upper()
    print('CP:', candidate_piece, 'C:', color)
    if disambig_file in {'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'}:
        for row in range(8):
            col = ord(disambig_file) - ord('a')
            if board[row][col] == candidate_piece:
                from_square = indices_to_pos(row, col)
                return piece_letter + from_square + target_square
    else:
        for col in range(8):
            print('number')
            row = int(disambig_file) - 1
            if board[row][col] == candidate_piece:
                from_square = indices_to_pos(row, col)
                return piece_letter + from_square + target_square

    return None

def print_piece_move(board, best_piece, best_row, best_col, target_row, target_col, piece, color):
    promotion_move = _format_promotion_move(best_piece, best_row, best_col, target_row, target_col, piece)
    if promotion_move:
        move_played = promotion_move
        opponent_color = 'w' if color == 'b' else 'b'
        opp_king_row, opp_king_col = find_king(board, opponent_color)
        if opp_king_row != -1 and is_king_in_check(board, opp_king_row, opp_king_col, opponent_color):
            move_played += '+'
        return move_played
    disambiguation = get_move_disambiguation(board, best_piece, best_row, best_col, target_row, target_col)

    if color == 'b':
        if best_piece == 'p' and target_row == 0 and best_row == 1:
            if piece in WHITE_PIECES:
                move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + '=Q'
            else:
                move_played = indices_to_pos(target_row, target_col) + '=Q'
        else:
            if disambiguation:
                if piece in WHITE_PIECES:
                    move_played = best_piece.upper() + disambiguation + 'x' + indices_to_pos(target_row, target_col)
                else:
                    move_played = best_piece.upper() + disambiguation + indices_to_pos(target_row, target_col)
            else:
                if best_piece != 'p':
                    if piece in WHITE_PIECES:
                        move_played = best_piece.upper() + 'x' + indices_to_pos(target_row, target_col)
                    else:
                        move_played = best_piece.upper() + indices_to_pos(target_row, target_col)
                else:
                    if piece in WHITE_PIECES:
                        move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col)
                    else:
                        move_played = indices_to_pos(target_row, target_col)
    elif color == 'w':
        if best_piece == 'P' and target_row == 7 and best_row == 6:
            if piece in BLACK_PIECES:
                move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + '=Q'
            else:
                move_played = indices_to_pos(target_row, target_col) + '=Q'
        else:
            if disambiguation:
                if piece in BLACK_PIECES:
                    move_played = best_piece.upper() + disambiguation + 'x' + indices_to_pos(target_row, target_col)
                else:
                    move_played = best_piece.upper() + disambiguation + indices_to_pos(target_row, target_col)
            else:
                if best_piece != 'P':
                    if piece in BLACK_PIECES:
                        move_played = best_piece.upper() + 'x' + indices_to_pos(target_row, target_col)
                    else:
                        move_played = best_piece.upper() + indices_to_pos(target_row, target_col)
                else:
                    if piece in BLACK_PIECES:
                        move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col)
                    else:
                        move_played = indices_to_pos(target_row, target_col)

    # Check if this move puts opponent in check
    opponent_color = 'w' if color == 'b' else 'b'
    opp_king_row, opp_king_col = find_king(board, opponent_color)
    if opp_king_row != -1 and is_king_in_check(board, opp_king_row, opp_king_col, opponent_color):
        move_played += '+'

    return move_played

def _king_on_square_in_check(board, row, col, color):
    """True if placing color's king on (row, col) would be in check."""
    king_piece = 'K' if color == 'w' else 'k'
    kr, kc = find_king(board, color)
    if kr < 0 or kc < 0:
        return True
    test_board = [r[:] for r in board]
    test_board[kr][kc] = '0'
    test_board[row][col] = king_piece
    return is_king_in_check(test_board, row, col, color)

def can_castle(board, color, side):
    """True if color may legally castle now (rights, clear squares, not in/through check)."""
    global king_move, king_move_white
    if side not in {'kingside', 'queenside'}:
        return False
    king_piece = 'K' if color == 'w' else 'k'
    rook_piece = 'R' if color == 'w' else 'r'
    king_row = 0 if color == 'w' else 7
    if color == 'b':
        if king_move != 0:
            return False
    elif king_move_white != 0:
        return False
    if board[king_row][4] != king_piece:
        return False
    rook_col = 7 if side == 'kingside' else 0
    if board[king_row][rook_col] != rook_piece:
        return False
    if side == 'kingside':
        between = [(king_row, 5), (king_row, 6)]
        path = [(king_row, 4), (king_row, 5), (king_row, 6)]
    else:
        between = [(king_row, 1), (king_row, 2), (king_row, 3)]
        path = [(king_row, 4), (king_row, 3), (king_row, 2)]
    for r, c in between:
        if board[r][c] != '0':
            return False
    for r, c in path:
        if _king_on_square_in_check(board, r, c, color):
            return False
    return True

def _can_still_castle(board, color):
    """True if the side may still castle on at least one side (king unmoved, not both rooks gone)."""
    global king_move, king_move_white
    if color == 'b':
        if king_move != 0 or board[7][4] != 'k':
            return False
        return board[7][7] == 'r' or board[7][0] == 'r'
    if king_move_white != 0 or board[0][4] != 'K':
        return False
    return board[0][7] == 'R' or board[0][0] == 'R'

def score_king(board, row, col, color, stats):
    score = 0
    if color == 'b':
        if stats["endgame"]:
            if stats["black_pieces"] == 1:
                distance = abs(row - 3.5) + abs(col - 3.5)
                score += 7-distance
            if row in {7, 0} or col in {7, 0}:
                score -= 0.5# * SCORING_MODIFIERS["piece_activity_b"]
            if stats["black_bishops"] + stats["black_knights"] + stats["black_rooks"] + stats["black_queens"] == 0:
                distance = abs(row - 3.5) + abs(col - 3.5)
                score += (7-distance)/2# * SCORING_MODIFIERS["piece_activity_b"]
            directions = QUEEN_DELTAS
            for direction in directions:
                new_row = row + direction[0]
                new_col = col + direction[1]
                if 0 <= new_row < 8 and 0 <= new_col < 8:
                    if board[new_row][new_col] == 'P':
                        if not is_protected(board, new_row, new_col, 'b'):
                            score += 1# * SCORING_MODIFIERS["attack_b"]
#            if stats["edge_up_white_king"]:
#                if board[row+2][col] == 'K':
#                    score -= 1.5
#                score -= (7-row)/15
#            if stats["edge_down_white_king"]:
#                if board[row-2][col] == 'K':
#                    score -= 1.5
#                score -= row/15
#            if stats["edge_right_white_king"]:
#                if board[row][col-2] == 'K':
#                    score -= 1.5
#                score -= col/15
#            if stats["edge_left_white_king"]:
#                if board[row][col+2] == 'K':
#                    score -= 1.5
#                score -= (7-col)/15
        if not stats["can_castle"] and not stats["fake_castled"] and not stats["castled"]:
            score -= 2# * SCORING_MODIFIERS["king_safety_b"]
    else:
        if stats["endgame"]:
            if stats["white_pieces"] == 1:
                distance = abs(row - 3.5) + abs(col - 3.5)
                score -= 7-distance
            if row in {7, 0} or col in {7, 0}:
                score += 0.5# * SCORING_MODIFIERS["piece_activity_w"]
            if stats["white_bishops"] + stats["white_knights"] + stats["white_rooks"] + stats["white_queens"] == 0:
                distance = abs(row - 3.5) + abs(col - 3.5)
                score -= (7-distance)/2# * SCORING_MODIFIERS["piece_activity_w"]
            directions = QUEEN_DELTAS
            for direction in directions:
                new_row = row + direction[0]
                new_col = col + direction[1]
                if 0 <= new_row < 8 and 0 <= new_col < 8:
                    if board[new_row][new_col] == 'p':
                        if not is_protected(board, new_row, new_col, 'w'):
                            score -= 1# * SCORING_MODIFIERS["attack_w"]
#            if stats["edge_up_black_king"]:
#                if board[row+2][col] == 'k':
#                    score -= 1.5
#                score -= (7-row)/15
#            if stats["edge_down_black_king"]:
#                if board[row-2][col] == 'k':
#                    score -= 1.5
#                score -= row/15
#            if stats["edge_right_black_king"]:
#                if board[row][col-2] == 'k':
#                    score -= 1.5
#                score -= col/15
#            if stats["edge_left_black_king"]:
#                if board[row][col+2] == 'k':
#                    score -= 1.5
#                score -= (7-col)/15
        if not stats["can_castle_white"] and not stats["fake_castled_white"] and not stats["castled_white"]:
            score += 2# * SCORING_MODIFIERS["king_safety_b"]
    return score

def score_queen(board, row, col, color, stats):
    score = 0
    if color == 'b':
        if (row, col) in [(4, 3), (4, 4), (3, 3), (3, 4)]:
            score += 0.4# * SCORING_MODIFIERS["centralization_b"]
        if board[0][6] == 'K':
            if col in [5, 6, 7]:
                score += 0.7# * SCORING_MODIFIERS["attack_b"]
        if not stats["endgame"]:
            if open_file(board, col, 'b'):
              score += 0.3# * SCORING_MODIFIERS["piece_activity_b"]
            if open_file(board, col, 'w'):
              score += 0.3# * SCORING_MODIFIERS["piece_activity_b"]
            directions = QUEEN_DELTAS
            queen_squares = 0
            for direction in directions:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8 and board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                        queen_squares += 1
                        if board[new_row][new_col] in WHITE_PIECES:
                            break
                    else:
                        break
            score += queen_squares/27# * SCORING_MODIFIERS["piece_activity_b"]
        else:
            if stats["black_pieces"] == 2 and stats["white_pieces"] == 1:
                if is_king_in_check(board, stats["white_king_row"], stats["white_king_col"], 'w'):
                    score -= 10
                directions = KNIGHT_DELTAS
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] == 'K':
                            score += 1.3
        # Opening bonuses with smooth transition to middlegame
        if (row, col) in [(6, 4), (6, 2), (6, 3), (7, 3)]:
            score += 0.6 * stats["opening_weight"]# * SCORING_MODIFIERS["defense_b"]
        if (row, col) == (7, 3):
            score += 1.0 * stats["opening_weight"]# * SCORING_MODIFIERS["defense_b"]
    else:
        if (row, col) in [(4, 3), (4, 4), (3, 3), (3, 4)]:
            score -= 0.4# * SCORING_MODIFIERS["centralization_w"]
        if board[7][6] == 'k':
            if col in [5, 6, 7]:
                score += 0.7# * SCORING_MODIFIERS["attack_w"]
        if not stats["endgame"]:
            if open_file(board, col, 'w'):
              score -= 0.3# * SCORING_MODIFIERS["piece_activity_w"]
            if open_file(board, col, 'b'):
              score -= 0.3# * SCORING_MODIFIERS["piece_activity_w"]
            directions = QUEEN_DELTAS
            bad_queen_squares = 0
            for direction in directions:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8 and board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                        bad_queen_squares += 1
                        if board[new_row][new_col] in BLACK_PIECES:
                            break
                    else:
                        break
            score -= bad_queen_squares/27# * SCORING_MODIFIERS["piece_activity_w"]
        else:
            if stats["white_pieces"] == 2 and stats["black_pieces"] == 1:
                if is_king_in_check(board, stats["black_king_row"], stats["black_king_col"], 'b'):
                    score += 10
                directions = KNIGHT_DELTAS
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] == 'k':
                            score -= 1.3
                directions = [(1, 3), (1, -3), (-1, 3), (-1, -3), (3, 1), (3, -1), (-3, 1), (-3, -1)]
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if (new_row, new_col) in {(7, 7), (7, 0), (0, 0), (0, 7)}:
                            if board[new_row][new_col] == 'k':
                                score -= 1
                                corner_queen_score = corner_queen_mate(board, new_row, new_col, 'w')
                                score += corner_queen_score
                            elif (row, col) == (7, 0):
                                if board[6][0] == 'k' or board[7][1] == 'k':
                                    score -= 1
                                    corner_queen_score = corner_queen_mate(board, new_row, new_col, 'w')
                                    score += corner_queen_score
                            elif (row, col) == (7, 7):
                                if board[6][7] == 'k' or board[7][6] == 'k':
                                    score -= 1
                                    corner_queen_score = corner_queen_mate(board, new_row, new_col, 'w')
                                    score += corner_queen_score
                            elif (row, col) == (0, 0):
                                if board[0][1] == 'k' or board[1][0] == 'k':
                                    score -= 1
                                    corner_queen_score = corner_queen_mate(board, new_row, new_col, 'w')
                                    score += corner_queen_score
                            elif (row, col) == (0, 7):
                                if board[0][6] == 'k' or board[1][7] == 'k':
                                    score -= 1
                                    corner_queen_score = corner_queen_mate(board, new_row, new_col, 'w')
                                    score += corner_queen_score


        # Opening penalties with smooth transition
        if (row, col) in [(1, 4), (1, 2), (1, 3), (0, 3)]:
            score -= 0.6 * stats["opening_weight"]# * SCORING_MODIFIERS["defense_w"]
        if (row, col) == [(0, 3)]:
            score -= 1.0 * stats["opening_weight"]# * SCORING_MODIFIERS["defense_w"]
    return score

def score_rook(board, row, col, color, stats):
    score = 0
    if color == 'b':
        # Penalty for moving rooks early in the game (not on starting square unless castled)
        if ((row, col) != (7, 7) and board[7][6] != 'k') or ((row, col) != (7, 0) and board[7][2] != 'k'):
            score -= 0.7 * stats["opening_weight"]# * SCORING_MODIFIERS["piece_activity_b"]

        if board[0][6] == 'K':
            if col in [5, 6, 7] and row == 5:
                score += 0.6# * SCORING_MODIFIERS["attack_b"]
        if open_file(board, col, 'b'):
            score += 0.5# * SCORING_MODIFIERS["piece_activity_b"]
            if open_file(board, col, 'w'):
              score += 0.5# * SCORING_MODIFIERS["piece_activity_b"]
              if stats["rook_open_file"]:
                  score += 0.6# * SCORING_MODIFIERS["piece_activity_b"]
              stats["rook_open_file"] = True
        if not stats["endgame"]:
            if row == 1:
                score += 0.5# * SCORING_MODIFIERS["attack_b"]
                if stats["rook_7th_rank"]:
                    score += 0.8# * SCORING_MODIFIERS["attack_b"]
                stats["rook_7th_rank"] = True
            if not is_pinned_to_king(board, row, col, 'b'):
                rook_squares = 0
                directions = ROOK_DELTAS
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8 and board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                            rook_squares += 1
                            if board[new_row][new_col] in WHITE_PIECES:
                                break
                        else:
                            break
                score += rook_squares/14# * SCORING_MODIFIERS["piece_activity_b"]
        if stats["endgame"]:
            if stats["white_pieces"] == 1:
                if stats["black_rooks"] == 2:
                    if (row + 1 == stats["white_king_row"] or row -1 == stats["white_king_row"]) and not stats["rook_placed_row"] and not stats["rook_placed_col"]:
                      score += 3
                      stats["rook_placed_row"] = True
                    if (col + 1 == stats["white_king_col"] or col - 1 == stats["white_king_col"]) and not stats["rook_placed_row"] and not stats["rook_placed_col"]:
                        score += 3
                        stats["rook_placed_col"] = True
                    elif stats["rook_placed_row"]:
                        if row == stats["white_king_row"]:
                            score += 3
                    elif stats["rook_placed_col"]:
                        if col == stats["white_king_col"]:
                            score += 3
    else:
        # Penalty for moving rooks early in the game (not on starting rank)
        if ((row, col) != (0, 7) and board[0][6] != 'K') or ((row, col) != (0, 0) and board[0][2] != 'K'):
            score += 0.7 * stats["opening_weight"]# * SCORING_MODIFIERS["piece_activity_w"]

        if board[7][6] == 'k':
            if col in [5, 6, 7] and row == 2:
                score -= 0.6# * SCORING_MODIFIERS["attack_w"]
        if open_file(board, col, 'w'):
            score -= 0.5# * SCORING_MODIFIERS["piece_activity_w"]
            if open_file(board, col, 'b'):
              score -= 0.5# * SCORING_MODIFIERS["piece_activity_w"]
              if stats["rook_open_file_black"]:
                  score -= 0.6# * SCORING_MODIFIERS["piece_activity_w"]
              stats["rook_open_file_black"] = True
        if not stats["endgame"]:
            if row == 6:
                score -= 0.5# * SCORING_MODIFIERS["attack_w"]
                if stats["rook_7th_rank_black"]:
                    score -= 0.8# * SCORING_MODIFIERS["attack_w"]
                stats["rook_7th_rank_black"] = True
            if not is_pinned_to_king(board, row, col, 'w'):
                bad_rook_squares = 0
                directions = ROOK_DELTAS
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8 and board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                            bad_rook_squares += 1
                            if board[new_row][new_col] in BLACK_PIECES:
                                break
                        else:
                            break
                score -= bad_rook_squares/14# * SCORING_MODIFIERS["piece_activity_w"]
        else:
            if stats["black_pieces"] == 1:
                if stats["white_rooks"] == 2:
                    if (row + 1 == stats["black_king_row"] or row -1 == stats["black_king_row"]) and not stats["rook_placed_row_white"] and not stats["rook_placed_col_white"]:
                      score -= 3
                      stats["rook_placed_row_white"] = True
                    if (col + 1 == stats["black_king_col"] or col - 1 == stats["black_king_col"]) and not stats["rook_placed_row_white"] and not stats["rook_placed_col_white"]:
                        score -= 3
                        stats["rook_placed_col_white"] = True
                    elif stats["rook_placed_row_white"]:
                        if row == stats["black_king_row"]:
                            score -= 3
                    elif stats["rook_placed_col_white"]:
                        if col == stats["black_king_col"]:
                            score -= 3
    return score, stats

def score_knight(board, row, col, color, stats):
    score = 0
    if color == 'b':
        if (row, col) in [(4, 3), (4, 4), (3, 3), (3, 4)]:
            score += 0.6# * SCORING_MODIFIERS["centralization_b"]
        elif (col) == 0 or (col) == 7:
            score -= 0.2# * SCORING_MODIFIERS["piece_activity_b"]
        if (row) == 0 or (row) == 7:
            score -= 0.2# * SCORING_MODIFIERS["piece_activity_b"]
        elif row in [5, 4, 3, 2]:
            score += 0.2# * SCORING_MODIFIERS["centralization_b"]
            if row in [3, 2]:
                score += 0.3# * SCORING_MODIFIERS["attack_b"]
        directions = KNIGHT_DELTAS
        for direction in directions:
            new_row = row + direction[0]
            new_col = col + direction[1]
            if 0 <= new_row < 8 and 0 <= new_col < 8:
                threatened_piece = board[new_row][new_col]
                if threatened_piece in {'P', 'N', 'B', 'R'}:
                    score += 0.3# * SCORING_MODIFIERS["attack_b"]
                if threatened_piece in {'Q', 'K'}:
                    score += 0.5# * SCORING_MODIFIERS["attack_b"]
        if not stats["endgame"]:
            if is_protected_pawn(board, row, col, 'p'):
                score += 0.4# * SCORING_MODIFIERS["defense_b"]
            if (row, col) == (5, 5) and board[4][4] == 'p':
                score += 0.5# * SCORING_MODIFIERS["centralization_b"]
            if not is_pinned_to_king(board, row, col, 'b'):
                knight_squares = 0
                directions = KNIGHT_DELTAS
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8 and board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                        knight_squares += 1
                score += knight_squares/8# * SCORING_MODIFIERS["piece_activity_b"]
        # Opening penalties with smooth transition
        if (row, col) == (7, 1) or (row, col) == (7, 6):
            score -= 0.3 * stats["opening_weight"]# * SCORING_MODIFIERS["piece_activity_b"]
        if (row, col) == (5, 5) and board[4][5] == 'p':
            score += 0.5 * stats["opening_weight"]# * SCORING_MODIFIERS["centralization_b"]
    else:
        if (row, col) in [(4, 3), (4, 4), (3, 3), (3, 4)]:
            score -= 0.6# * SCORING_MODIFIERS["centralization_w"]
        elif (col) == 0 or (col) == 7:
            score += 0.2# * SCORING_MODIFIERS["piece_activity_w"]
        if (row) == 0 or (row) == 7:
            score += 0.2# * SCORING_MODIFIERS["piece_activity_w"]
        elif row in [5, 4, 3, 2]:
            score -= 0.2# * SCORING_MODIFIERS["centralization_w"]
            if row in [4, 5]:
                score -= 0.3# * SCORING_MODIFIERS["attack_w"]
        directions = KNIGHT_DELTAS
        for direction in directions:
            new_row = row + direction[0]
            new_col = col + direction[1]
            if 0 <= new_row < 8 and 0 <= new_col < 8:
                threatened_piece = board[new_row][new_col]
                if threatened_piece in {'p', 'n', 'b', 'r'}:
                    score -= 0.3# * SCORING_MODIFIERS["attack_w"]
                if threatened_piece in {'q', 'k'}:
                    score -= 0.5# * SCORING_MODIFIERS["attack_w"]
        if not stats["endgame"]:
            if (row, col) == (2, 2) and board[3][4] == 'P':
                score -= 0.5# * SCORING_MODIFIERS["centralization_w"]
            if is_protected_pawn(board, row, col, 'P'):
                score -= 0.4# * SCORING_MODIFIERS["defense_w"]
            if not is_pinned_to_king(board, row, col, 'w'):
                bad_knight_squares = 0
                directions = KNIGHT_DELTAS
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8 and board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                        bad_knight_squares += 1
                score -= bad_knight_squares/8# * SCORING_MODIFIERS["piece_activity_w"]
        # Opening bonuses with smooth transition
        if (row, col) == (0, 1) or (row, col) == (0, 6):
            score += 0.3 * stats["opening_weight"]# * SCORING_MODIFIERS["piece_activity_w"]
        if (row, col) == (2, 5) and board[3][5] == 'P':
            score -= 0.5 * stats["opening_weight"]# * SCORING_MODIFIERS["centralization_w"]
    return score

def score_bishop(board, row, col, color, stats):
    score = 0
    if color == 'b':
        if stats["black_bishops"] == 2:
            score += 0.6# * SCORING_MODIFIERS["piece_activity_b"]
        if (row, col) in [(4, 3), (4, 4), (3, 3), (3, 4)]:
            score += 0.3# * SCORING_MODIFIERS["centralization_b"]
        if not stats["endgame"]:
            if is_protected_pawn(board, row, col, 'p'):
                score += 0.4# * SCORING_MODIFIERS["defense_b"]
            if (row, col) == (3, 6):
                if board[2][5] == 'N' and board[0][3] == 'Q':
                    score += 0.9# * SCORING_MODIFIERS["piece_activity_b"]
                    if board[1][4] == 'B':
                      score -= 0.3# * SCORING_MODIFIERS["piece_activity_b"]
            if not is_pinned_to_king(board, row, col, 'b'):
                bishop_squares = 0
                directions = BISHOP_DELTAS
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8 and board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                            bishop_squares += 1
                            if board[new_row][new_col] in WHITE_PIECES:
                                break
                        else:
                            break
                score += bishop_squares/13# * SCORING_MODIFIERS["piece_activity_b"]
        # Opening penalties with smooth transition
        if (row, col) == (7, 2) or (row, col) == (7, 5):
            score -= 1.3 * stats["opening_weight"]# * SCORING_MODIFIERS["piece_activity_b"]
    else:
        if stats["white_bishops"] == 2:
            score -= 0.6# * SCORING_MODIFIERS["piece_activity_w"]
        if (row, col) in [(4, 3), (4, 4), (3, 3), (3, 4)]:
            score -= 0.3# * SCORING_MODIFIERS["centralization_w"]
        if not stats["endgame"]:
            if is_protected_pawn(board, row, col, 'P'):
                score -= 0.4# * SCORING_MODIFIERS["defense_w"]
            if (row, col) == (4, 6):
                if board[5][5] == 'n' and board[7][3] == 'q':
                    score -= 0.9# * SCORING_MODIFIERS["piece_activity_w"]
                    if board[6][4] == 'b':
                      score += 0.3# * SCORING_MODIFIERS["piece_activity_w"]
            if not is_pinned_to_king(board, row, col, 'w'):
                bad_bishop_squares = 0
                directions = BISHOP_DELTAS
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8 and board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                            bad_bishop_squares += 1
                            if board[new_row][new_col] in BLACK_PIECES:
                                break
                        else:
                            break
                score -= bad_bishop_squares/13# * SCORING_MODIFIERS["piece_activity_w"]
        # Opening bonuses with smooth transition
        if (row, col) == (0, 2) or (row, col) == (0, 5):
            score += 1.3 * stats["opening_weight"]# * SCORING_MODIFIERS["piece_activity_w"]
    return score

def score_pawn(board, row, col, color, stats):
    score = 0
    backwards_left = False
    backwards_right = False
    even_left = False
    even_right = False

    opening = stats.get("opening", False)
    endgame = stats.get("endgame", False)
    black_king_row = stats.get("black_king_row", 7)
    black_king_col = stats.get("black_king_col", 4)
    white_king_row = stats.get("white_king_row", 0)
    white_king_col = stats.get("white_king_col", 4)

    light_square = is_light_square(row, col)

    # A pawn on the final rank should already be represented as a promoted
    # piece. Some simulated search branches can leave a stale pawn there while
    # unwinding; do not run normal pawn-structure indexing off the board.
    if (color == 'b' and row == 0) or (color == 'w' and row == 7):
        return score

    if color == 'b':
        if stats["black_light_squared_bishop"] and not light_square:
            score += 0.3# * SCORING_MODIFIERS["piece_activity_b"]# * SCORING_MODIFIERS["pawn_structure_b"]
        if stats["black_dark_squared_bishop"] and light_square:
            score += 0.3# * SCORING_MODIFIERS["piece_activity_b"]# * SCORING_MODIFIERS["pawn_structure_b"]
        if stats["white_light_squared_bishop"] and not light_square:
            score += 0.3# * SCORING_MODIFIERS["piece_activity_b"]# * SCORING_MODIFIERS["pawn_structure_b"]
        if stats["white_dark_squared_bishop"] and light_square:
            score += 0.3# * SCORING_MODIFIERS["piece_activity_b"]# * SCORING_MODIFIERS["pawn_structure_b"]

        # Passed pawn detection (left/right/center)
        passed_pawn, passed_straight = check_passed_pawn(board, row, col, color)

        if passed_pawn and passed_straight:
            score += 0.7# * SCORING_MODIFIERS["attack_b"]
            score += (7 - row) / 7# * SCORING_MODIFIERS["attack_b"]
            if endgame:
                score += 0.5
                score += (7 - row) ** 2 / 25

        # Backward pawn detection
        if col > 0:
            if board[row][col - 1] == 'p':
                even_left = True
            for i in range(7):
                r = row + i
                if r > 7: break
                if board[r][col - 1] == 'p':
                    break
                if r == 7:
                    backwards_left = True
        else:
            backwards_left = True

        if col < 7:
            if board[row][col + 1] == 'p':
                even_right = True
            for i in range(7):
                r = row + i
                if r > 7: break
                if board[r][col + 1] == 'p':
                    break
                if r == 7:
                    backwards_right = True
        else:
            backwards_right = True

        if backwards_left and backwards_right:
            if row == 6:
                if board[7][col] != 'k':
                    score -= 0.2# * SCORING_MODIFIERS["pawn_structure_b"]
                    if row > 0 and board[row - 1][col] == 'P':
                        score -= 0.3# * SCORING_MODIFIERS["pawn_structure_b"]
                    if passed_straight:
                        score -= 0.5# * SCORING_MODIFIERS["pawn_structure_b"]
                else:
                    score -= 0.4
                    if row > 0 and board[row - 1][col] == 'p':
                        score -= 0.5# * SCORING_MODIFIERS["pawn_structure_w"]
                    if passed_straight:
                        score -= 0.7# * SCORING_MODIFIERS["pawn_structure_w"]
            else:
                score -= 0.3# * SCORING_MODIFIERS["pawn_structure_b"]
                if row > 0 and board[row - 1][col] == 'P':
                    score -= 0.4# * SCORING_MODIFIERS["pawn_structure_b"]
                if passed_straight:
                    score -= 0.6# * SCORING_MODIFIERS["pawn_structure_b"]
        if (even_left and backwards_right) or (even_right and backwards_left):
            if col != 0 and col != 7:
                if row != 6:
                    score -= 0.3# * SCORING_MODIFIERS["pawn_structure_b"]

        # Doubled pawn penalty
        for i in range(1, 8):
            r = row - i
            if r < 0: break
            if board[r][col] == 'p':
                score -= 1# * SCORING_MODIFIERS["pawn_structure_b"]
                break

        if (row, col) == (4, 3) and board[4][4] == 'p':
            score += 1# * SCORING_MODIFIERS["pawn_structure_b"]# * SCORING_MODIFIERS["centralization_b"]
        if (row, col) in [(5, 2), (4, 2), (5, 5), (4, 5), (5, 3), (5, 4)]:
            score += 0.6# * SCORING_MODIFIERS["pawn_structure_b"]
        if (row, col) in [(4, 3), (4, 4), (3, 3), (3, 4)]:
            score += 1.4# * SCORING_MODIFIERS["centralization_b"]
            if opening:
                score += 0.8# * SCORING_MODIFIERS["centralization_b"]
        if (row, col) == (4, 4):
            score += 0.3# * SCORING_MODIFIERS["pawn_structure_b"]# * SCORING_MODIFIERS["centralization_b"]

        # King shielding and central control
        if not endgame:
            if col < 7:
                if row + 1 <= 7 and board[row+1][col+1] == 'p':
                    score += 0.2# * SCORING_MODIFIERS["pawn_structure_b"]
                if row - 1 >= 0 and board[row-1][col+1] == 'p':
                    score += 0.2# * SCORING_MODIFIERS["pawn_structure_b"]
            if col > 0:
                if row + 1 <= 7 and board[row+1][col-1] == 'p':
                    score += 0.2# * SCORING_MODIFIERS["pawn_structure_b"]
                if row - 1 >= 0 and board[row-1][col-1] == 'p':
                    score += 0.2# * SCORING_MODIFIERS["pawn_structure_b"]

            if black_king_row == 7 and black_king_col not in {3, 4}:
                if (row, col) in {(black_king_row - 1, black_king_col),
                                  (black_king_row - 1, black_king_col + 1),
                                  (black_king_row - 1, black_king_col - 1)}:
                    score += 0.8# * SCORING_MODIFIERS["defense_b"]

            score += ((7 - row) / (20 if col in {2, 3, 4, 5} else 30))# * SCORING_MODIFIERS["attack_b"]

            if board[7][5] in {'k'} or board[7][6] in {'k'} or board[7][7] in {'k'}:
                if col in {5, 6, 7}:
                    score -= ((7 - row) / 15)# * SCORING_MODIFIERS["attack_b"]

            if col + 1 <= 7 and row > 0:
                if board[row - 1][col + 1] in {'N', 'B', 'R', 'Q', 'K'}:
                    score += 0.8# * SCORING_MODIFIERS["attack_b"]
            if col - 1 >= 0 and row > 0:
                if board[row - 1][col - 1] in {'N', 'B', 'R', 'Q', 'K'}:
                    score += 0.8# * SCORING_MODIFIERS["attack_b"]

        else:
            score += (7 - row) ** 2 / 20# * SCORING_MODIFIERS["attack_b"]

    else:
        if stats["white_light_squared_bishop"] and not light_square:
            score -= 0.3# * SCORING_MODIFIERS["piece_activity_w"]# * SCORING_MODIFIERS["pawn_structure_w"]
        if stats["white_dark_squared_bishop"] and light_square:
            score -= 0.3# * SCORING_MODIFIERS["piece_activity_w"]# * SCORING_MODIFIERS["pawn_structure_w"]
        if stats["black_light_squared_bishop"] and not light_square:
            score -= 0.3# * SCORING_MODIFIERS["piece_activity_w"]# * SCORING_MODIFIERS["pawn_structure_w"]
        if stats["black_dark_squared_bishop"] and light_square:
            score -= 0.3# * SCORING_MODIFIERS["piece_activity_w"]# * SCORING_MODIFIERS["pawn_structure_w"]

        passed_pawn, passed_straight = check_passed_pawn(board, row, col, color)

        if passed_pawn and passed_straight:
            score -= 0.7# * SCORING_MODIFIERS["attack_w"]
            score -= row / 7# * SCORING_MODIFIERS["attack_w"]
            if endgame:
                score -= 0.5
                score -= row ** 2 / 25
        if col > 0:
            if board[row][col - 1] == 'P':
                even_left = True
            for i in range(7):
                r = row - i
                if r < 0: break
                if board[r][col - 1] == 'P':
                    break
                if r == 0:
                    backwards_left = True
        else:
            backwards_left = True


        if col < 7:
            if board[row][col + 1] == 'P':
                even_right = True
            for i in range(7):
                r = row - i
                if r < 0: break
                if board[r][col + 1] == 'P':
                    break
                if r == 0:
                    backwards_right = True
        else:
            backwards_right = True

        if backwards_left and backwards_right:
            if row == 1:
                if board[0][col] != 'K':
                    score += 0.2# * SCORING_MODIFIERS["pawn_structure_w"]
                    if row + 1 <= 7 and board[row + 1][col] == 'p':
                        score += 0.3# * SCORING_MODIFIERS["pawn_structure_w"]
                    if passed_straight:
                        score += 0.5# * SCORING_MODIFIERS["pawn_structure_w"]
                else:
                    score += 0.4
                    if row + 1 <= 7 and board[row + 1][col] == 'p':
                        score += 0.5# * SCORING_MODIFIERS["pawn_structure_w"]
                    if passed_straight:
                        score += 0.7# * SCORING_MODIFIERS["pawn_structure_w"]
            else:
                score += 0.3# * SCORING_MODIFIERS["pawn_structure_w"]
                if row + 1 <= 7 and board[row + 1][col] == 'p':
                    score += 0.4# * SCORING_MODIFIERS["pawn_structure_w"]
                if passed_straight:
                    score += 0.6# * SCORING_MODIFIERS["pawn_structure_w"]
        if (even_left and backwards_right) or (even_right and backwards_left):
            if col != 0 and col != 7:
                if row != 1:
                    score -= 0.3# * SCORING_MODIFIERS["pawn_structure_b"]

        # Doubled pawn penalty
        for i in range(1, 8):
            r = row + i
            if r > 7: break
            if board[r][col] == 'P':
                score += 1# * SCORING_MODIFIERS["pawn_structure_w"]
                break

        if (row, col) == (3, 3) and board[3][4] == 'P':
            score -= 1# * SCORING_MODIFIERS["pawn_structure_w"]# * SCORING_MODIFIERS["centralization_w"]
        if (row, col) in [(4, 3), (4, 4), (3, 3), (3, 4)]:
            score -= 1.4# * SCORING_MODIFIERS["centralization_w"]
            if opening:
                score -= 0.8# * SCORING_MODIFIERS["centralization_w"]
        if (row, col) in [(2, 2), (3, 2), (2, 5), (3, 5), (2, 3), (2, 4)]:
            score -= 0.6# * SCORING_MODIFIERS["pawn_structure_w"]

        if not endgame:
            if col < 7:
                if board[row + 1][col + 1] == 'P':
                    score -= 0.2# * SCORING_MODIFIERS["pawn_structure_w"]
                if board[row - 1][col + 1] == 'P':
                    score -= 0.2# * SCORING_MODIFIERS["pawn_structure_w"]
            if col > 0:
                if board[row + 1][col - 1] == 'P':
                    score -= 0.2# * SCORING_MODIFIERS["pawn_structure_w"]
                if board[row - 1][col - 1] == 'P':
                    score -= 0.2# * SCORING_MODIFIERS["pawn_structure_w"]

            if white_king_row == 0 and white_king_col not in {3, 4}:
                if (row, col) in {(white_king_row + 1, white_king_col),
                                  (white_king_row + 1, white_king_col + 1),
                                  (white_king_row + 1, white_king_col - 1)}:
                    score -= 0.8# * SCORING_MODIFIERS["defense_w"]

            score -= row / (20 if col in {2, 3, 4, 5} else 30)# * SCORING_MODIFIERS["attack_w"]

            if board[0][5] in {'K'} or board[0][6] in {'K'} or board[0][7] in {'K'}:
                if col in {5, 6, 7}:
                    score -= row / 15# * SCORING_MODIFIERS["attack_w"]

            if col + 1 <= 7 and row < 7:
                if board[row + 1][col + 1] in {'n', 'b', 'r', 'q', 'k'}:
                    score -= 0.8# * SCORING_MODIFIERS["attack_w"]
            if col - 1 >= 0 and row < 7:
                if board[row + 1][col - 1] in {'n', 'b', 'r', 'q', 'k'}:
                    score -= 0.8# * SCORING_MODIFIERS["attack_w"]
        else:
            score -= row ** 2 / 20# * SCORING_MODIFIERS["attack_w"]

    return score


def check_passed_pawn(board, row, col, color):

    passed_left = False
    passed_right = False
    passed_straight = False

    if color == 'b':
        if col > 0:
            for i in range(1, 8):
                r = row - i
                if r < 0: break
                if board[r][col - 1] == 'P':
                    break
                if r == 0:
                    passed_left = True
        else:
            passed_left = True

        if col < 7 and passed_left:
            for i in range(1, 8):
                r = row - i
                if r < 0: break
                if board[r][col + 1] == 'P':
                    break
                if r == 0:
                    passed_right = True
        else:
            passed_right = True

        for i in range(1, 8):
            r = row - i
            if r < 0: break
            if board[r][col] == 'P':
                break
            if r == 0:
                passed_straight = True
    else:
        if col > 0:
            for i in range(1, 8):
                r = row + i
                if r > 7: break
                if board[r][col - 1] == 'p':
                    break
                if r == 7:
                    passed_left = True
        else:
            passed_left = True

        if col < 7 and passed_left:
            for i in range(1, 8):
                r = row + i
                if r > 7: break
                if board[r][col + 1] == 'p':
                    break
                if r == 7:
                    passed_right = True
        else:
            passed_right = True

        for i in range(1, 8):
            r = row + i
            if r > 7: break
            if board[r][col] == 'p':
                break
            if r == 7:
                passed_straight = True

    if passed_left and passed_right and passed_straight:
        return True, True
    else:
        if passed_straight:
            return False, True
        else:
            return False, False
def print_moves(last_move, number_of_moves, game_moves):
    """Compact PGN line: N. white black (e.g. 1. e4 e5 2. Nf3 Nc6). last_move/number_of_moves kept for callers."""
    opening_moves = ""
    for i in range(0, len(game_moves), 2):
        move_no = i // 2 + 1
        opening_moves += str(move_no) + '. ' + game_moves[i]
        if i + 1 < len(game_moves):
            opening_moves += ' ' + game_moves[i + 1] + ' '
        else:
            opening_moves += ' '
    opening_moves = opening_moves.strip()
    print(opening_moves)
    return opening_moves



def is_checkmate(board, player):
    """Optimized: Check king moves first (fastest), then other pieces. No random shuffle."""
    white_king_row, white_king_col = find_king(board, 'w')
    black_king_row, black_king_col = find_king(board, 'b')
    rows = BOARD_ROWS
    cols = BOARD_COLS

    # OPTIMIZATION: Check king moves first (fastest to check, often provides escape)
    if player == 'b':
        king_row, king_col = black_king_row, black_king_col
        king_piece = 'k'
        opponent_pieces = WHITE_PIECES
    else:
        king_row, king_col = white_king_row, white_king_col
        king_piece = 'K'
        opponent_pieces = BLACK_PIECES

    # Try king moves first (8 directions)
    king_dirs = QUEEN_DELTAS
    for dr, dc in king_dirs:
        r, c = king_row + dr, king_col + dc
        if 0 <= r < 8 and 0 <= c < 8:
            if board[r][c] == '0' or board[r][c] in opponent_pieces:
                captured = board[r][c]
                board[king_row][king_col] = '0'
                board[r][c] = king_piece
                if player == 'b':
                    if not is_king_in_check(board, r, c, 'b'):
                        board[king_row][king_col] = king_piece
                        board[r][c] = captured
                        return False
                else:
                    if not is_king_in_check(board, r, c, 'w'):
                        board[king_row][king_col] = king_piece
                        board[r][c] = captured
                        return False
                board[king_row][king_col] = king_piece
                board[r][c] = captured

    # Now check other pieces
    for row in rows:
        row_data = board[row]
        for col in cols:
            piece = row_data[col]
            if player == 'b':
                if piece == 'p':
                    # OPTIMIZATION: Fixed order - captures first (3,4), then advances (1,2)
                    directions = [3, 4, 1, 2]  # Captures first, then advances
                    for direction in directions:
                        if direction == 1 and row == 6 and board[row-2][col] == '0' and board[row-1][col] == '0':
                            board[row][col] = '0'
                            board[row-2][col] = 'p'
                            if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                board[row][col] = 'p'
                                board[row-2][col] = '0'
                                return False
                            board[row][col] = 'p'
                            board[row-2][col] = '0'

                        elif direction == 2 and row > 0 and board[row-1][col] == '0':
                            board[row][col] = '0'
                            tr, tc = row - 1, col
                            promotion_choices = BLACK_PROMOTION_PIECES if tr == 0 else ('p',)
                            for promoted in promotion_choices:
                                board[tr][tc] = promoted
                                if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                    board[row][col] = 'p'
                                    board[tr][tc] = '0'
                                    return False
                            board[row][col] = 'p'
                            board[tr][tc] = '0'

                        elif direction == 3 and row > 0 and col > 0 and board[row-1][col-1] in WHITE_PIECES:
                            captured_piece = board[row-1][col-1]
                            board[row][col] = '0'
                            tr, tc = row - 1, col - 1
                            promotion_choices = BLACK_PROMOTION_PIECES if tr == 0 else ('p',)
                            for promoted in promotion_choices:
                                board[tr][tc] = promoted
                                if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                    board[row][col] = 'p'
                                    board[tr][tc] = captured_piece
                                    return False
                            board[row][col] = 'p'
                            board[tr][tc] = captured_piece

                        elif direction == 4 and row > 0 and col < 7 and board[row-1][col+1] in WHITE_PIECES:
                            captured_piece = board[row-1][col+1]
                            board[row][col] = '0'
                            tr, tc = row - 1, col + 1
                            promotion_choices = BLACK_PROMOTION_PIECES if tr == 0 else ('p',)
                            for promoted in promotion_choices:
                                board[tr][tc] = promoted
                                if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                    board[row][col] = 'p'
                                    board[tr][tc] = captured_piece
                                    return False
                            board[row][col] = 'p'
                            board[tr][tc] = captured_piece

                elif piece == 'n':
                    directions = KNIGHT_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        new_row = row + direction[0]
                        new_col = col + direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'n'
                                if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                    board[row][col] = 'n'
                                    board[new_row][new_col] = captured_piece
                                    return False
                                board[row][col] = 'n'
                                board[new_row][new_col] = captured_piece

                elif piece == 'b':
                    directions = BISHOP_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                    captured_piece = board[new_row][new_col]
                                    board[row][col] = '0'
                                    board[new_row][new_col] = 'b'
                                    if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                        board[row][col] = 'b'
                                        board[new_row][new_col] = captured_piece
                                        return False
                                    board[row][col] = 'b'
                                    board[new_row][new_col] = captured_piece
                                else:
                                    break
                                if board[new_row][new_col] == 'P' or board[new_row][new_col] == 'N' or board[new_row][new_col] == 'B' or board[new_row][new_col] == 'R' or board[new_row][new_col] == 'Q':
                                    break
                            else:
                                break

                elif piece == 'r':
                    directions = ROOK_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                    captured_piece = board[new_row][new_col]
                                    board[row][col] = '0'
                                    board[new_row][new_col] = 'r'
                                    if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                        board[row][col] = 'r'
                                        board[new_row][new_col] = captured_piece
                                        return False
                                    board[row][col] = 'r'
                                    board[new_row][new_col] = captured_piece
                                else:
                                    break
                                if board[new_row][new_col] == 'P' or board[new_row][new_col] == 'N' or board[new_row][new_col] == 'B' or board[new_row][new_col] == 'R' or board[new_row][new_col] == 'Q':
                                    break
                            else:
                                break

                elif piece == 'q':
                    directions = QUEEN_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                    captured_piece = board[new_row][new_col]
                                    board[row][col] = '0'
                                    board[new_row][new_col] = 'q'
                                    if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                        board[row][col] = 'q'
                                        board[new_row][new_col] = captured_piece
                                        return False
                                    board[row][col] = 'q'
                                    board[new_row][new_col] = captured_piece
                                else:
                                    break
                                if board[new_row][new_col] == 'P' or board[new_row][new_col] == 'N' or board[new_row][new_col] == 'B' or board[new_row][new_col] == 'R' or board[new_row][new_col] == 'Q':
                                    break
                            else:
                                break

                elif piece == 'k':
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    directions = QUEEN_DELTAS
                    for direction in directions:
                        new_row = row + direction[0]
                        new_col = col + direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'k'
                                black_king_row, black_king_col = find_king(board, 'b')
                                if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                    board[row][col] = 'k'
                                    board[new_row][new_col] = captured_piece
                                    black_king_row, black_king_col = find_king(board, 'b')
                                    return False
                                board[row][col] = 'k'
                                board[new_row][new_col] = captured_piece
                                black_king_row, black_king_col = find_king(board, 'b')
            else:
                if piece == 'P':
                    # OPTIMIZATION: Fixed order - captures first (3,4), then advances (1,2)
                    directions = [3, 4, 1, 2]  # Captures first, then advances
                    for direction in directions:
                        if direction == 1 and row == 1 and board[row+2][col] == '0' and board[row+1][col] == '0':
                            board[row][col] = '0'
                            board[row+2][col] = 'P'
                            if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                board[row][col] = 'P'
                                board[row+2][col] = '0'
                                return False
                            board[row][col] = 'P'
                            board[row+2][col] = '0'

                        elif direction == 2 and row < 7 and board[row+1][col] == '0':
                            board[row][col] = '0'
                            tr, tc = row + 1, col
                            promotion_choices = WHITE_PROMOTION_PIECES if tr == 7 else ('P',)
                            for promoted in promotion_choices:
                                board[tr][tc] = promoted
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    board[row][col] = 'P'
                                    board[tr][tc] = '0'
                                    return False
                            board[row][col] = 'P'
                            board[tr][tc] = '0'

                        elif direction == 3 and row < 7 and col > 0 and board[row+1][col-1] in BLACK_PIECES:
                            captured_piece = board[row+1][col-1]
                            board[row][col] = '0'
                            tr, tc = row + 1, col - 1
                            promotion_choices = WHITE_PROMOTION_PIECES if tr == 7 else ('P',)
                            for promoted in promotion_choices:
                                board[tr][tc] = promoted
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    board[row][col] = 'P'
                                    board[tr][tc] = captured_piece
                                    return False
                            board[row][col] = 'P'
                            board[tr][tc] = captured_piece

                        elif direction == 4 and row < 7 and col < 7 and board[row+1][col+1] in BLACK_PIECES:
                            captured_piece = board[row+1][col+1]
                            board[row][col] = '0'
                            tr, tc = row + 1, col + 1
                            promotion_choices = WHITE_PROMOTION_PIECES if tr == 7 else ('P',)
                            for promoted in promotion_choices:
                                board[tr][tc] = promoted
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    board[row][col] = 'P'
                                    board[tr][tc] = captured_piece
                                    return False
                            board[row][col] = 'P'
                            board[tr][tc] = captured_piece

                elif piece == 'N':
                    directions = KNIGHT_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        new_row = row + direction[0]
                        new_col = col + direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'N'
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    board[row][col] = 'N'
                                    board[new_row][new_col] = captured_piece
                                    return False
                                board[row][col] = 'N'
                                board[new_row][new_col] = captured_piece

                elif piece == 'B':
                    directions = BISHOP_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                    captured_piece = board[new_row][new_col]
                                    board[row][col] = '0'
                                    board[new_row][new_col] = 'B'
                                    if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        board[row][col] = 'B'
                                        board[new_row][new_col] = captured_piece
                                        return False
                                    board[row][col] = 'B'
                                    board[new_row][new_col] = captured_piece
                                else:
                                    break
                                if board[new_row][new_col] in BLACK_PIECES:
                                    break
                            else:
                                break

                elif piece == 'R':
                    directions = ROOK_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                    captured_piece = board[new_row][new_col]
                                    board[row][col] = '0'
                                    board[new_row][new_col] = 'R'
                                    if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        board[row][col] = 'R'
                                        board[new_row][new_col] = captured_piece
                                        return False
                                    board[row][col] = 'R'
                                    board[new_row][new_col] = captured_piece
                                else:
                                    break
                                if board[new_row][new_col] in BLACK_PIECES:
                                    break
                            else:
                                break

                elif piece == 'Q':
                    directions = QUEEN_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                    captured_piece = board[new_row][new_col]
                                    board[row][col] = '0'
                                    board[new_row][new_col] = 'Q'
                                    if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        board[row][col] = 'Q'
                                        board[new_row][new_col] = captured_piece
                                        return False
                                    board[row][col] = 'Q'
                                    board[new_row][new_col] = captured_piece
                                else:
                                    break
                                if board[new_row][new_col] in BLACK_PIECES:
                                    break
                            else:
                                break

                elif piece == 'K':
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    directions = QUEEN_DELTAS
                    for direction in directions:
                        new_row = row + direction[0]
                        new_col = col + direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'K'
                                white_king_row, white_king_col = find_king(board, 'w')
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    board[row][col] = 'K'
                                    board[new_row][new_col] = captured_piece
                                    white_king_row, white_king_col = find_king(board, 'w')
                                    return False
                                board[row][col] = 'K'
                                board[new_row][new_col] = captured_piece
                                white_king_row, white_king_col = find_king(board, 'w')

    return True


def is_king_in_check(board, king_row, king_col, player):
    """Optimized: Check only pieces that can attack the king, not all 64 squares."""
    # Check pawn attacks first (fastest, most common)
    if player == 'b':  # Black king, check white pawns
        if king_row > 0:
            if king_col > 0 and board[king_row-1][king_col-1] == 'P':
                return True
            if king_col < 7 and board[king_row-1][king_col+1] == 'P':
                return True
    else:  # White king, check black pawns
        if king_row < 7:
            if king_col > 0 and board[king_row+1][king_col-1] == 'p':
                return True
            if king_col < 7 and board[king_row+1][king_col+1] == 'p':
                return True

    # Check knight attacks (8 possible squares)
    knight_piece = 'N' if player == 'b' else 'n'
    for dr, dc in KNIGHT_DELTAS:
        r, c = king_row + dr, king_col + dc
        if 0 <= r < 8 and 0 <= c < 8 and board[r][c] == knight_piece:
            return True

    # Check king attacks (8 adjacent squares)
    king_piece = 'K' if player == 'b' else 'k'
    for dr, dc in KING_DELTAS:
        r, c = king_row + dr, king_col + dc
        if 0 <= r < 8 and 0 <= c < 8 and board[r][c] == king_piece:
            return True

    # Check sliding pieces (rooks, bishops, queens) along rays to king
    # Diagonals (bishops/queens)
    bishop_piece = 'B' if player == 'b' else 'b'
    queen_piece = 'Q' if player == 'b' else 'q'
    for dr, dc in BISHOP_DELTAS:
        for i in range(1, 8):
            r, c = king_row + i * dr, king_col + i * dc
            if not (0 <= r < 8 and 0 <= c < 8):
                break
            piece = board[r][c]
            if piece == '0':
                continue
            if piece == bishop_piece or piece == queen_piece:
                return True
            break  # Blocked by another piece

    # Orthogonal (rooks/queens)
    rook_piece = 'R' if player == 'b' else 'r'
    for dr, dc in ROOK_DELTAS:
        for i in range(1, 8):
            r, c = king_row + i * dr, king_col + i * dc
            if not (0 <= r < 8 and 0 <= c < 8):
                break
            piece = board[r][c]
            if piece == '0':
                continue
            if piece == rook_piece or piece == queen_piece:
                return True
            break  # Blocked by another piece

    return False

# --- Cached wrapper (must come immediately after definition) ---
# Store the optimized function as uncached version for the cache wrapper
_is_king_in_check_uncached = is_king_in_check
def is_king_in_check(board, king_row, king_col, player):
    """Cached wrapper for optimized is_king_in_check."""
    if king_row is None or king_col is None or king_row < 0 or king_col < 0:
        return False
    return _is_king_in_check_cached(board_to_hash(board), king_row, king_col, player)

def is_pinned_to_king(board, row, col, player):
    threat = False
    king = False
    piece = board[row][col]
    opponent = 'b' if player == 'w' else 'w'
    if player == 'b':
        if piece in BLACK_BN:
            directions = [(1, 0), (-1, 0)]
            for direction in directions:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in ROOK_QUEEN_W:
                            threat = True
                        if board[new_row][new_col] == 'k':
                            king = True
                        if threat and king:
                          return True
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break

            threat = False
            king = False
            directions = [(0, 1), (0, -1)]
            for direction in directions:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in ROOK_QUEEN_W:
                            threat = True
                        if board[new_row][new_col] == 'k':
                            king = True
                        if threat and king:
                          return True
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break
        if piece in BLACK_NR:
            threat = False
            king = False
            directions = [(1, 1), (-1, -1)]
            for direction in directions:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in BISHOP_QUEEN_W:
                            threat = True
                        if board[new_row][new_col] == 'k':
                            king = True
                        if threat and king:
                          return True
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break

            threat = False
            king = False
            directions = [(-1, 1), (1, -1)]
            for direction in directions:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in BISHOP_QUEEN_W:
                            threat = True
                        if board[new_row][new_col] == 'k':
                            king = True
                        if threat and king:
                          return True
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break

    elif player == 'w':
        if piece in WHITE_BN:
            threat = False
            king = False
            directions = [(0, 1), (0, -1)]
            for direction in directions:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in ROOK_QUEEN_B:
                            threat = True
                        if board[new_row][new_col] == 'K':
                            king = True
                        if threat and king:
                          return True
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break

            threat = False
            king = False
            directions = [(1, 0), (-1, 0)]
            for direction in directions:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in ROOK_QUEEN_B:
                            threat = True
                        if board[new_row][new_col] == 'K':
                            king = True
                        if threat and king:
                          return True
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break
        if piece in WHITE_NR:
            threat = False
            king = False
            directions = [(1, 1), (-1, -1)]
            for direction in directions:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in BISHOP_QUEEN_B:
                            threat = True
                        if board[new_row][new_col] == 'K':
                            king = True
                        if threat and king:
                          return True
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break

            threat = False
            king = False
            directions = [(-1, 1), (1, -1)]
            for direction in directions:
                for i in range(1, 8):
                    new_row = row + i * direction[0]
                    new_col = col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in BISHOP_QUEEN_B:
                            threat = True
                        if board[new_row][new_col] == 'K':
                            king = True
                        if threat and king:
                          return True
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break

    return False

def is_protected(board, row, col, player):
    opponent = 'b' if player == 'w' else 'w'
    if player == 'b':
        defenders = check_defenders_lower(board, row, col)
        attackers = check_defenders_upper(board, row, col)
        if defenders >= attackers:
            return True
        else:
            return False

    elif player == 'w':
        defenders = check_defenders_upper(board, row, col)
        attackers = check_defenders_lower(board, row, col)
        if defenders >= attackers:
            return True
        else:
            return False


def is_draw(board):
    pieces = 0
    black_pieces = 0
    white_pieces = 0
    black_knights = 0
    white_knights = 0
    black_bishops = 0
    white_bishops = 0
    for row in range(8):
        for col in range(8):
            if board[row][col] != '0':
                pieces += 1
            if board[row][col] in {'p', 'n', 'b', 'r', 'q', 'k'}:
                black_pieces += 1
            elif board[row][col] in {'P', 'N', 'B', 'R', 'Q', 'K'}:
                white_pieces += 1
            elif board[row][col] == 'b':
                black_bishops += 1
            elif board[row][col] == 'B':
                white_bishops += 1
            elif board[row][col] == 'n':
                black_knights += 1
            elif board[row][col] == 'N':
                white_knights += 1
    if pieces == 2:
        print('Draw by insuffiecient material')
        #sys.exit()
    if pieces == 3 and white_knights == 1:
        print('Draw by insuffiecient material')
        #sys.exit()
    if pieces == 3 and black_knights == 1:
        print('Draw by insuffiecient material')
        #sys.exit()
    if pieces == 4 and black_knights == 1 and white_knights == 1:
        print('Draw by insuffiecient material')
        #sys.exit()
    if pieces == 4 and black_bishops == 1 and white_bishops == 1:
        print('Draw by insuffiecient material')
        #sys.exit()
    if pieces == 4 and black_bishops == 1 and white_knights == 1:
        print('Draw by insuffiecient material')
        #sys.exit()
    if pieces == 4 and black_knights == 1 and white_bishops == 1:
        print('Draw by insuffiecient material')
        #sys.exit()
    if pieces == 3 and black_bishops == 1:
        print('Draw by insuffiecient material')
        #sys.exit()
    if pieces == 3 and white_bishops == 1:
        print('Draw by insuffiecient material')
        #sys.exit()

def is_protected_piece(board, row, col, piece):
    """Legacy function - checks if piece type exists on path to square"""
    if piece in {'r', 'q', 'R', 'Q'}:
        directions = ROOK_DELTAS
        for direction in directions:
            for i in range(1, 8):
                new_row = row + i * direction[0]
                new_col = col + i * direction[1]
                if 0 <= new_row < 8 and 0 <= new_col < 8:
                    if board[new_row][new_col] == piece:
                        return True
                    if board[new_row][new_col] != '0':
                        break
                else:
                    break
    if piece in {'b', 'q', 'B', 'Q'}:
        directions = BISHOP_DELTAS
        for direction in directions:
            for i in range(1, 8):
                new_row = row + i * direction[0]
                new_col = col + i * direction[1]
                if 0 <= new_row < 8 and 0 <= new_col < 8:
                    if board[new_row][new_col] == piece:
                        return True
                    if board[new_row][new_col] != '0':
                        break
                else:
                    break
    elif piece in {'n', 'N'}:
        directions = KNIGHT_DELTAS
        for direction in directions:
            new_row = row + direction[0]
            new_col = col + direction[1]
            if 0 <= new_row < 8 and 0 <= new_col < 8:
                if board[new_row][new_col] == piece:
                    return True
    return False
def get_move_disambiguation(board, best_piece, best_row, best_col, target_row, target_col):
    """
    Find all pieces of same type that can legally move to target square FROM CURRENT POSITION.
    Returns minimal disambiguation: '', 'file', 'rank', or 'both'
    Prefers file over rank when possible.
    """
    ambiguous_pieces = []

    # Find all pieces of same type (excluding source and target squares)
    for row in range(8):
        for col in range(8):
            # Skip the source square (where piece came from) and target square (where piece moved to)
            if (row == best_row and col == best_col) or (row == target_row and col == target_col):
                continue

            if board[row][col] == best_piece:
                # Check if this piece can actually move to target from its current position
                can_move = False

                if best_piece in {'r', 'q', 'R', 'Q'}:
                    # Rook/queen horizontal/vertical moves
                    if row == target_row or col == target_col:
                        # Check if path is clear (treating original position as still occupied)
                        path_clear = True
                        if row == target_row:
                            # Moving along same row
                            step = 1 if target_col > col else -1
                            for c in range(col + step, target_col, step):
                                if board[row][c] != '0':
                                    path_clear = False
                                    break
                        else:
                            # Moving along same column
                            step = 1 if target_row > row else -1
                            for r in range(row + step, target_row, step):
                                if board[r][col] != '0':
                                    path_clear = False
                                    break
                        if path_clear:
                            can_move = True

                if best_piece in {'b', 'q', 'B', 'Q'}:
                    # Bishop/queen diagonal moves
                    row_diff = abs(row - target_row)
                    col_diff = abs(col - target_col)
                    if row_diff == col_diff and row_diff > 0:
                        # Check if path is clear (treating original position as still occupied)
                        path_clear = True
                        row_step = 1 if target_row > row else -1
                        col_step = 1 if target_col > col else -1
                        r, c = row + row_step, col + col_step
                        while r != target_row:
                            if board[r][c] != '0':
                                path_clear = False
                                break
                            r += row_step
                            c += col_step
                        if path_clear:
                            can_move = True

                if best_piece in {'n', 'N'}:
                    # Knight moves
                    row_diff = abs(row - target_row)
                    col_diff = abs(col - target_col)
                    if (row_diff == 2 and col_diff == 1) or (row_diff == 1 and col_diff == 2):
                        can_move = True

                # Check if destination is occupied by a friendly piece (illegal move)
                if can_move:
                    dest_piece = board[target_row][target_col]
                    if dest_piece != '0':  # Destination occupied
                        # Check if same color (friendly piece)
                        if best_piece.isupper() == dest_piece.isupper():
                            can_move = False  # Can't capture own piece

                if can_move:
                    # Ensure the candidate move is legal (does not leave own king in check)
                    temp_board = fast_copy_board(board)
                    temp_board[target_row][target_col] = best_piece
                    temp_board[row][col] = '0'
                    moving_color = 'w' if best_piece.isupper() else 'b'
                    king_row, king_col = find_king(temp_board, moving_color)
                    if king_row != -1 and is_king_in_check(temp_board, king_row, king_col, moving_color):
                        can_move = False

                if can_move:
                    ambiguous_pieces.append((row, col))

    if not ambiguous_pieces:
        return ''

    # If another candidate shares the same file, use rank.
    for row, col in ambiguous_pieces:
        if col == best_col:
            return str(8 - best_row)

    # Otherwise use file (same rank or neither).
    return indices_to_pos_col(best_col)

def is_protected_pawn(board, row, col, piece):
    if piece == 'p':
        directions = WHITE_PAWN_CAPTURE_DELTAS
        for direction in directions:
            new_row = row + direction[0]
            new_col = col + direction[1]
            if 0 <= new_row < 8 and 0 <= new_col < 8:
                if board[new_row][new_col] == piece:
                    return True
    elif piece == 'P':
        directions = BLACK_PAWN_CAPTURE_DELTAS
        for direction in directions:
            new_row = row + direction[0]
            new_col = col + direction[1]
            if 0 <= new_row < 8 and 0 <= new_col < 8:
                if board[new_row][new_col] == piece:
                    return True
    return False

def open_file(board, col, turn):
    if turn == 'w':
        for row in range(8):
            if board[row][col] == 'P':
                return False
    elif turn == 'b':
        for row in range(8):
            if board[row][col] == 'p':
                return False
    return True

def corner_queen_mate(board, target_row, target_col, winner):
    print('yolo')
    score = 0
    if winner == 'w':
        for row in range(8):
            for col in range(8):
                if board[row][col] == 'K':
                    distance = abs(row - target_row) + abs(col - target_col)
                    score -= (7 - distance)*10
    elif winner == 'b':
        for row in range(8):
            for col in range(8):
                if board[row][col] == 'k':
                    distance = abs(row - target_row) + abs(col - target_col)
                    score += (7 - distance)*10
    return score

def parse_move(move):
    move = move.lower()
    pattern = r'^([kqrnb])?([a-h])([1-8])'
    match = re.match(pattern, move)
    if match:
        piece = match.group(1) if match.group(1) else 'P'  # If no piece letter, it's a pawn
        col = match.group(2)
        row = int(match.group(3))
        return piece.upper(), col, row, None
    else:
        pattern = r'^([kqrnb])([a-h1-8])([a-h])([1-8])'
        match_2 = re.match(pattern, move)
        if match_2:
            piece = match_2.group(1) if match_2.group(1) else 'P'  # Disambiguated piece SAN
            col = match_2.group(3)  # Destination file
            row = int(match_2.group(4))  # Destination rank
            disambig = match_2.group(2)
            return piece.upper(), col, row, disambig

def extract_long_algebraic(move):
    if len(move) != 5:
        raise ValueError("Move must be exactly 5 characters long (e.g., 'Nb8c6')")

    piece = move[0]          # 'N'
    from_square = move[1:3]  # 'b8'
    to_square = move[3:5]    # 'c6'

    from_col = from_square[0]
    from_row = from_square[1]
    to_col = to_square[0]
    to_row = to_square[1]

    return piece, from_row, from_col, to_row, to_col

def normalize_pgn(pgn_str):
    return ' '.join(pgn_str.strip().split())

def clean_move(move):
    move = re.sub(r'[x+#]', '', move)
    move = re.sub(r'=.', '', move)
    return move

def is_pawn_capture(move):
    return bool(re.match(r'^[a-h]x[a-h][1-8](=?[QRNB])?[\+#]?$', move))


def convert_move(board, to_row, to_col, piece, color):
    if color == 'b':
        if piece == 'n':
            directions = KNIGHT_DELTAS
            for direction in directions:
                new_row = to_row + direction[0]
                new_col = to_col + direction[1]
                if 0 <= new_row < 8 and 0 <= new_col < 8:
                    if board[new_row][new_col] == 'n':
                        return new_row, new_col
        elif piece == 'b':
            directions = BISHOP_DELTAS
            for direction in directions:
                for i in range(1, 8):
                    new_row = to_row + i * direction[0]
                    new_col = to_col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] == 'b':
                            return new_row, new_col
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break
        elif piece == 'r':
            directions = ROOK_DELTAS
            for direction in directions:
                for i in range(1, 8):
                    new_row = to_row + i * direction[0]
                    new_col = to_col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] == 'r':
                            return new_row, new_col
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break
        elif piece == 'q':
            directions = QUEEN_DELTAS
            for direction in directions:
                for i in range(1, 8):
                    new_row = to_row + i * direction[0]
                    new_col = to_col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] == 'q':
                            return new_row, new_col
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break
        elif piece == 'p':
            if to_row == 4:
                if board[to_row+1][to_col] == 'p':
                    return to_row+1, to_col
                else:
                    return to_row+2, to_col
            else:
                return to_row+1, to_col
        elif piece == 'k':
              directions = QUEEN_DELTAS
              for direction in directions:
                  new_row = to_row + direction[0]
                  new_col = to_col + direction[1]
                  if 0 <= new_row < 8 and 0 <= new_col < 8:
                      if board[new_row][new_col] == 'k':
                          return new_row, new_col
    elif color == 'w':
        if piece == 'n':
            directions = KNIGHT_DELTAS
            for direction in directions:
                new_row = to_row + direction[0]
                new_col = to_col + direction[1]
                if 0 <= new_row < 8 and 0 <= new_col < 8:
                    if board[new_row][new_col] == 'N':
                        print(new_row, new_col)
                        return new_row, new_col
        elif piece == 'b':
            directions = BISHOP_DELTAS
            for direction in directions:
                for i in range(1, 8):
                    new_row = to_row + i * direction[0]
                    new_col = to_col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] == 'B':
                            return new_row, new_col
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break
        elif piece == 'r':
            directions = ROOK_DELTAS
            for direction in directions:
                for i in range(1, 8):
                    new_row = to_row + i * direction[0]
                    new_col = to_col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] == 'R':
                            return new_row, new_col
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break
        elif piece == 'q':
            directions = QUEEN_DELTAS
            for direction in directions:
                for i in range(1, 8):
                    new_row = to_row + i * direction[0]
                    new_col = to_col + i * direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] == 'Q':
                            return new_row, new_col
                        if board[new_row][new_col] != '0':
                            break
                    else:
                        break
        elif piece == 'p':
            if to_row == 3:
                if board[to_row-1][to_col] == 'P':
                    return to_row-1, to_col
                else:
                    return to_row-2, to_col
            else:
                return to_row-1, to_col
        elif piece == 'k':
              directions = QUEEN_DELTAS
              for direction in directions:
                  new_row = to_row + direction[0]
                  new_col = to_col + direction[1]
                  if 0 <= new_row < 8 and 0 <= new_col < 8:
                      if board[new_row][new_col] == 'K':
                          return new_row, new_col
    # Default return if piece not found
    return None, None


def _path_clear(board, from_row, from_col, to_row, to_col):
    dr = to_row - from_row
    dc = to_col - from_col
    step_r = 0 if dr == 0 else (1 if dr > 0 else -1)
    step_c = 0 if dc == 0 else (1 if dc > 0 else -1)
    rr, cc = from_row + step_r, from_col + step_c
    while (rr, cc) != (to_row, to_col):
        if board[rr][cc] != '0':
            return False
        rr += step_r
        cc += step_c
    return True


def _find_san_from_square(board, piece_letter, to_row, to_col, color, disambig=None):
    """Resolve from-square for SAN when convert_move() is ambiguous or fails."""
    if not piece_letter:
        return convert_move(board, to_row, to_col, 'p', color)
    pl = piece_letter.lower()
    target = piece_letter.upper() if color == 'w' else piece_letter.lower()
    dest = board[to_row][to_col]
    enemies = set('pnbrqk') if color == 'w' else set('PNBRQK')
    candidates = []
    for r in range(8):
        for c in range(8):
            if board[r][c] != target:
                continue
            if disambig:
                if disambig in 'abcdefgh' and indices_to_pos_col(c) != disambig:
                    continue
                if disambig in '12345678' and str(r + 1) != disambig:
                    continue
            dr = to_row - r
            dc = to_col - c
            ok = False
            if pl == 'n':
                ok = (abs(dr), abs(dc)) in {(2, 1), (1, 2)}
            elif pl == 'k':
                ok = max(abs(dr), abs(dc)) == 1
            elif pl == 'r':
                ok = (dr == 0 or dc == 0) and (dr != 0 or dc != 0)
                if ok:
                    ok = _path_clear(board, r, c, to_row, to_col)
            elif pl == 'b':
                ok = abs(dr) == abs(dc) and dr != 0
                if ok:
                    ok = _path_clear(board, r, c, to_row, to_col)
            elif pl == 'q':
                ok = (dr == 0 or dc == 0 or abs(dr) == abs(dc)) and (dr != 0 or dc != 0)
                if ok:
                    ok = _path_clear(board, r, c, to_row, to_col)
            if ok:
                candidates.append((r, c))
    if not candidates:
        return None, None
    if len(candidates) == 1:
        return candidates[0]
    if dest in enemies:
        for r, c in candidates:
            if _path_clear(board, r, c, to_row, to_col):
                return r, c
    return candidates[0]


def extract_moves(pgn_str):
    pattern = r'\b(?:O-O-O|O-O|0-0-0|0-0|[a-hRNBQK][a-h1-8x=+#]*)\b'
    moves = re.findall(pattern, pgn_str)
    return [m.replace('O-O-O', '0-0-0').replace('O-O', '0-0') for m in moves]


def _split_opening_main_and_variations(pgn_str):
    """Split PGN into alternating main-line text and parenthetical sideline segments."""
    segments = []
    buf = []
    i = 0
    while i < len(pgn_str):
        ch = pgn_str[i]
        if ch == '(':
            if buf:
                segments.append(('main', ''.join(buf)))
                buf = []
            depth = 1
            j = i + 1
            while j < len(pgn_str) and depth:
                if pgn_str[j] == '(':
                    depth += 1
                elif pgn_str[j] == ')':
                    depth -= 1
                j += 1
            segments.append(('var', pgn_str[i + 1:j - 1]))
            i = j
        else:
            buf.append(ch)
            i += 1
    if buf:
        segments.append(('main', ''.join(buf)))
    return segments


def _opening_variation_branch_len(var_text):
    """Return ply count before a sideline, from a leading move number (e.g. 3... or 4.)."""
    text = var_text.strip()
    m = re.match(r'^(\d+)\s*\.\s*\.{2,3}\s*', text)
    if m:
        move_no = int(m.group(1))
        return (move_no - 1) * 2 + 1
    m = re.match(r'^(\d+)\s*\.\s+', text)
    if m:
        move_no = int(m.group(1))
        return (move_no - 1) * 2
    return None


def _canonical_opening_moves(moves):
    """Normalize SAN tokens for opening-book comparison."""
    out = []
    for move in moves:
        token = clean_move(move)
        token = token.replace('O-O-O', '0-0-0').replace('O-O', '0-0')
        out.append(token)
    return out


def _raw_opening_moves(moves):
    """Keep executable SAN tokens while normalizing castle spelling."""
    return [m.replace('O-O-O', '0-0-0').replace('O-O', '0-0') for m in moves]


def _strip_variation_prefix(var_text):
    """Remove a leading move-number prefix from variation text."""
    text = var_text.strip()
    m = re.match(r'^(\d+)\s*\.\s*\.{2,3}\s*', text)
    if m:
        return text[m.end():]
    m = re.match(r'^(\d+)\s*\.\s+', text)
    if m:
        return text[m.end():]
    return text


def _opening_book_walk(pgn_str, prefix_moves, played):
    """
    Walk PGN main line and variations; return next book move for `played`.
    A sideline is active only after its branch move appears in `played`.
    """
    segments = _split_opening_main_and_variations(pgn_str)
    main_text = ''.join(text for kind, text in segments if kind == 'main')
    main_moves = prefix_moves + _raw_opening_moves(extract_moves(main_text))
    main_canonical = _canonical_opening_moves(main_moves)

    main_so_far = ''
    fork_var_first_moves = []
    for kind, text in segments:
        if kind == 'main':
            main_so_far += text
            continue

        branch_base = prefix_moves + _raw_opening_moves(extract_moves(main_so_far))
        branch_len = _opening_variation_branch_len(text)
        if branch_len is None:
            branch_len = len(branch_base)
        branch_prefix = branch_base[:branch_len]
        branch_prefix_canonical = _canonical_opening_moves(branch_prefix)

        if len(played) < branch_len or played[:branch_len] != branch_prefix_canonical:
            continue

        var_body = _strip_variation_prefix(text)
        var_first = _raw_opening_moves(extract_moves(var_body))
        if not var_first:
            continue

        var_first_canonical = _canonical_opening_moves(var_first)
        if len(played) > branch_len and played[branch_len] != var_first_canonical[0]:
            continue

        if len(played) == branch_len:
            fork_var_first_moves.append(var_first[0])
            continue

        if '(' in var_body:
            var_next = _opening_book_walk(var_body, branch_prefix, played)
        else:
            var_line = branch_prefix + var_first
            var_line_canonical = _canonical_opening_moves(var_line)
            if len(played) < len(var_line) and played == var_line_canonical[:len(played)]:
                var_next = var_line[len(played)]
            else:
                var_next = None

        if var_next is not None:
            return var_next

    if len(played) < len(main_moves) and played == main_canonical[:len(played)]:
        return main_moves[len(played)]

    if len(played) == len(main_moves) and fork_var_first_moves:
        return fork_var_first_moves[0]

    return None


def _all_opening_book_lines(pgn_str, prefix_moves=None):
    """
    Recursively expand parenthetical PGN into ordered complete move sequences.
    """
    prefix_moves = prefix_moves or []
    segments = _split_opening_main_and_variations(pgn_str)
    lines = []

    main_text = ''.join(text for kind, text in segments if kind == 'main')
    main_moves = prefix_moves + _raw_opening_moves(extract_moves(main_text))

    main_so_far = ''
    for kind, text in segments:
        if kind == 'main':
            main_so_far += text
            continue

        branch_base = prefix_moves + _raw_opening_moves(extract_moves(main_so_far))
        branch_len = _opening_variation_branch_len(text)
        if branch_len is None:
            branch_len = len(branch_base)
        branch_prefix = branch_base[:branch_len]

        var_body = _strip_variation_prefix(text)
        if '(' in var_body:
            lines.extend(_all_opening_book_lines(var_body, branch_prefix))
        else:
            var_moves = _raw_opening_moves(extract_moves(var_body))
            if var_moves:
                lines.append(branch_prefix + var_moves)

    if main_moves:
        lines.append(main_moves)

    return lines


def opening_book_next_move(pgn_str, played_moves):
    """
    Return the next book move for `played_moves`, or None if off-book.

    Supports parenthetical sidelines (including nested), e.g.:
      1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 (3...Nf6 4. O-O Nxe4 5. Re1) 4. Ba4
    """
    played = _canonical_opening_moves(played_moves)
    return _opening_book_walk(pgn_str, [], played)


def _promotion_piece_from_notation(move_notation, is_white_piece):
    """
    Parse promotion choice from SAN/UCI text.
    Supports:
      - SAN: e8=Q, exd8=N, ... (+/# suffix ignored)
      - UCI: e7e8q, e2e1n
    Returns engine-piece letter with correct case, defaulting to queen.
    """
    default_piece = 'Q' if is_white_piece else 'q'
    if not move_notation:
        return default_piece
    raw = str(move_notation).strip()
    if not raw:
        return default_piece

    # SAN style "...=Q" (may include check/mate suffix)
    m = re.search(r'=\s*([QRBNqrbn])', raw)
    if m:
        p = m.group(1).upper()
        # Engine only models Q/N promotions; rook/bishop from PGN map to queen.
        p = 'N' if p == 'N' else 'Q'
        return p if is_white_piece else p.lower()

    # UCI style "...q" (exactly from-to + promotion piece)
    uci = re.search(r'^[a-h][1-8][a-h][1-8]([qrbnQRBN])$', raw)
    if uci:
        p = uci.group(1).upper()
        p = 'N' if p == 'N' else 'Q'
        return p if is_white_piece else p.lower()

    return default_piece


def _opening_book_key_piece(board, from_row, from_col, to_row, to_col, next_move_san):
    """
    Fifth tuple field for opening-book result_scores. `clean_move()` strips '=Q' etc., so
    parse_move yields 'P' for pawn promotions — recover the real piece from raw SAN.
    Otherwise use the character on the source square (correct case for white/black).
    """
    if not (0 <= from_row < 8 and 0 <= from_col < 8 and 0 <= to_row < 8 and 0 <= to_col < 8):
        return 'P'
    src = board[from_row][from_col]
    if src == 'P' and to_row == 7:
        return _promotion_piece_from_notation(next_move_san, True)
    if src == 'p' and to_row == 0:
        return _promotion_piece_from_notation(next_move_san, False)
    return src


def _apply_engine_reply_move(board, from_row, from_col, target_row, target_col, moved_piece_symbol):
    """
    During static analysis / predicted lines: place the engine's reply on the board.
    `moved_piece_symbol` is the 5th field from best_move2 / best_move2_black (may already
    be Q/N or q/n after promotion). If that field is still P/p but the source square holds
    a promoted piece, use the board piece so undo restores correctly.
    """
    sym = moved_piece_symbol
    actual = board[from_row][from_col]
    if sym == 'P' and actual in WHITE_PROMOTION_PIECES:
        sym = actual
    elif sym == 'p' and actual in BLACK_PROMOTION_PIECES:
        sym = actual
    board[from_row][from_col] = '0'
    board[target_row][target_col] = sym
    if sym == 'P' and target_row == 7:
        board[target_row][target_col] = 'Q'
    elif sym == 'p' and target_row == 0:
        board[target_row][target_col] = 'q'


def _undo_engine_reply_move(board, from_row, from_col, target_row, target_col, moved_piece_symbol, captured_piece):
    # Use the piece actually on the destination (handles P vs Q/N after promotion on source).
    effective = board[target_row][target_col]
    board[from_row][from_col] = moved_piece_symbol
    board[target_row][target_col] = captured_piece


def players_turn(board, next_move, notation_move):
    global number_of_moves, white_king_row, white_king_col, white_move_count
    blind = 'flase'
    original_move_notation = next_move  # Save original for en passant detection
    if next_move == '0-0':
      en_passant = 'false'
      board[0][4] = '0'
      board[0][6] = 'K'
      board[0][7] = '0'
      board[0][5] = 'R'
      white_king_row, white_king_col = 0, 6  # Update king position
      if blind != 'y':
          print_board(board)
          print()

    elif next_move == '0-0-0':
      en_passant = 'false'
      board[0][4] = '0'
      board[0][2] = 'K'
      board[0][0] = '0'
      board[0][3] = 'R'
      white_king_row, white_king_col = 0, 2  # Update king position'
      if blind != 'y':
          print_board(board)
          print()

    elif next_move in {'en', 'en_passant', 'passant'}:
      en_passant = 'false'
      from_square = input("From what square: ").strip().lower()
      to_square = input("To what square: ").strip().lower()
      from_row, from_col = pos_to_indices(from_square)
      to_row, to_col = pos_to_indices(to_square)
      board[from_row][from_col] = '0'
      board[from_row][to_col] = '0'
      board[to_row][to_col] = 'P'
      black_king_row, black_king_col = find_king(board, 'b')
      if is_king_in_check(board, black_king_row, black_king_col, 'b'):
          move_played = indices_to_pos_col(from_col) + 'x' + indices_to_pos(to_row, to_col) + '+'
      else:
          move_played = indices_to_pos_col(from_col) + 'x' + indices_to_pos(to_row, to_col)
      if blind != 'y':
          print_board(board)
          print()

    else:
        if len(clean_move(next_move)) == 5:
            print("Long Algebraic")
            next_move = clean_move(next_move)
            piece, from_row, from_col, to_row, to_col = extract_long_algebraic(next_move)
            pos = str(from_col) + str(from_row)
            print("POS1:", pos)
            row, col = pos_to_indices(pos)
            print("POS2:", pos)
            pos = str(to_col) + str(to_row)
            target_row, target_col = pos_to_indices(pos)
            best_move = [row, col, target_row, target_col]
        elif is_pawn_capture(next_move):
            if len(next_move) >= 4:
                col, row = next_move[2], next_move[3]
                from_col = pos_to_indices_col(next_move[0])
                pos = str(col) + str(row)
                print(pos)
                to_row, to_col = pos_to_indices(pos)
                best_move = [to_row-1, from_col, to_row, to_col]
            else:
                raise ValueError(f"Invalid pawn capture move format: {next_move}")
        else:
            next_move = clean_move(next_move)
            piece, to_col, to_row, disambig = parse_move(next_move)
            if piece is None or to_col is None or to_row is None:
                raise ValueError(f"Could not parse move: {next_move}")
            pos = str(to_col) + str(to_row)
            row, col = pos_to_indices(pos)
            from_row, from_col = convert_move(board, row, col, piece.lower(), 'w')
            if from_row is None or from_col is None:
                from_row, from_col = _find_san_from_square(board, piece, row, col, 'w', disambig)
            if from_row is None or from_col is None:
                raise ValueError(f"Could not find piece for move: {next_move}")
            best_move = [from_row, from_col, row, col]
        if len(best_move) < 4:
            raise ValueError(f"Invalid best_move format: {best_move}")
        from_row, from_col, to_row, to_col = best_move[0], best_move[1], best_move[2], best_move[3]
        s = board[to_row][to_col]
        if board[from_row][from_col] != '0' and s != 'P' and s != 'R' and s != 'N' and s != 'B' and s != 'K' and s != 'Q':
            piece = board[from_row][from_col]
            captured = board[to_row][to_col]
            black_king_row, black_king_col = find_king(board, 'b')

            # Handle en passant from opponent (white pawn capturing en passant)
            # En passant: white pawn on rank 5 (row 3) captures black pawn that just moved 2 squares
            # The captured pawn is on rank 5 (row 3), adjacent file, and we move to rank 6 (row 2)
            if piece == 'P' and captured == '0':
                 if to_col != from_col:
                     board[to_row][to_col] = 'P'
                     board[from_row][to_col] = '0'
                     board[from_row][from_col] = '0'

            if piece == 'P' and to_row == 7:
                board[from_row][from_col] = '0'
                # Parse promotion from original notation (cleaned move text loses "=X").
                promotion_piece = _promotion_piece_from_notation(original_move_notation, True)
                board[to_row][to_col] = promotion_piece
            else:
                board[from_row][from_col] = '0'
                board[to_row][to_col] = piece
                # Update king position if king moved
                if piece == 'K':
                    white_king_row, white_king_col = to_row, to_col
            next_move = print_piece_move(board, piece, from_row, from_col, to_row, to_col, captured, 'w')
            if piece == 'P' and from_row == 1 and to_row == 3:
                en_passant = from_col
            else:
                en_passant = 'false'
            if blind != 'y':
                print_board(board)
                print()
            if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                if is_checkmate(board, 'b'):
                    print('CHECKMATE! You win!')
                    #sys.exit()


    is_draw(board)
    number_of_moves += 1
    game_moves.append(notation_move)
    output = print_moves('b', number_of_moves, game_moves)
    print(output)

def players_turn_white(board, next_move, notation_move):
    global number_of_moves, black_king_row, black_king_col, black_move_count
    original_move_notation = next_move  # Save original for en passant detection
    if next_move == '0-0':
      en_passant = 'false'
      board[7][4] = '0'
      board[7][6] = 'k'
      board[7][7] = '0'
      board[7][5] = 'r'
      black_king_row, black_king_col = 7, 6  # Update king position
      print_board(board)
      print()
    elif next_move == '0-0-0':
      en_passant = 'false'
      board[7][4] = '0'
      board[7][2] = 'k'
      board[7][0] = '0'
      board[7][3] = 'r'
      black_king_row, black_king_col = 7, 2  # Update king position
      print_board(board)
      print()
    elif next_move in {'en', 'en_passant', 'passant'}:
      en_passant = 'false'
      from_square = input("From what square: ").strip().lower()
      to_square = input("To what square: ").strip().lower()
      from_row, from_col = pos_to_indices(from_square)
      to_row, to_col = pos_to_indices(to_square)
      board[from_row][from_col] = '0'
      board[from_row][to_col] = '0'
      board[to_row][to_col] = 'p'
      white_king_row, white_king_col = find_king(board, 'w')
      if is_king_in_check(board, white_king_row, white_king_col, 'w'):
          move_played = indices_to_pos_col(from_col) + 'x' + indices_to_pos(to_row, to_col) + '+'
      else:
          move_played = indices_to_pos_col(from_col) + 'x' + indices_to_pos(to_row, to_col)
      print_board(board)
      print()

    else:
        if len(clean_move(next_move)) == 5:
            next_move = clean_move(next_move)
            piece, from_row, from_col, to_row, to_col = extract_long_algebraic(next_move)
            pos = str(from_col) + str(from_row)
            row, col = pos_to_indices(pos)
            pos = str(to_col) + str(to_row)
            target_row, target_col = pos_to_indices(pos)
            best_move = [row, col, target_row, target_col]
        elif is_pawn_capture(next_move):
            if len(next_move) >= 4:
                col, row = next_move[2], next_move[3]
                from_col = pos_to_indices_col(next_move[0])
                pos = str(col) + str(row)
                to_row, to_col = pos_to_indices(pos)
                best_move = [to_row+1, from_col, to_row, to_col]
            else:
                raise ValueError(f"Invalid pawn capture move format: {next_move}")
        else:
            next_move = clean_move(next_move)
            piece, to_col, to_row, disambig = parse_move(next_move)
            if piece is None or to_col is None or to_row is None:
                raise ValueError(f"Could not parse move: {next_move}")
            pos = str(to_col) + str(to_row)
            row, col = pos_to_indices(pos)
            from_row, from_col = convert_move(board, row, col, piece.lower(), 'b')
            if from_row is None or from_col is None:
                from_row, from_col = _find_san_from_square(board, piece, row, col, 'b', disambig)
            if from_row is None or from_col is None:
                raise ValueError(f"Could not find piece for move: {next_move}")
            best_move = [from_row, from_col, row, col]
        if len(best_move) < 4:
            raise ValueError(f"Invalid best_move format: {best_move}")
        from_row, from_col, to_row, to_col = best_move[0], best_move[1], best_move[2], best_move[3]
        s = board[to_row][to_col]
        if board[from_row][from_col] not in {'0', 'P', 'N', 'B', 'R', 'Q'} and s not in BLACK_PIECES:
            piece = board[from_row][from_col]
            captured = board[to_row][to_col]
            white_king_row, white_king_col = find_king(board, 'w')

            # Handle en passant from opponent (black pawn capturing en passant)
            # En passant: black pawn on rank 4 (row 4) captures white pawn that just moved 2 squares
            # The captured pawn is on rank 4 (row 4), adjacent file, and we move to rank 3 (row 5)
            if piece == 'p' and captured == '0':
                 if to_col != from_col:
                     board[to_row][to_col] = 'p'
                     board[from_row][to_col] = '0'
                     board[from_row][from_col] = '0'

            if piece == 'p' and to_row == 0:
                board[from_row][from_col] = '0'
                # Parse promotion from original notation (cleaned move text loses "=X").
                promotion_piece = _promotion_piece_from_notation(original_move_notation, False)
                board[to_row][to_col] = promotion_piece
            else:
                board[from_row][from_col] = '0'
                board[to_row][to_col] = piece
                # Update king position if king moved
                if piece == 'k':
                    black_king_row, black_king_col = to_row, to_col
            if piece == 'p' and from_row == 6 and to_row == 4:
                en_passant = from_col
            else:
                en_passant = 'false'
            print_board(board)
            print()
            if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                if is_checkmate(board, 'w'):
                    print('CHECKMATE! You win!')
                    #sys.exit()

    is_draw(board)
    number_of_moves += 1
    game_moves.append(notation_move)
    output = print_moves('w', number_of_moves, game_moves)
    print(output)

def print_board(board):
    for row in board:
        print(' '.join(str(cell) for cell in row))
    print()  # Print a space after the board


def pick_random_square(board):
    while True:
        row = random.randint(0, 7)
        col = random.randint(0, 7)
        s = board[row][col]
        if s == 'p' or s == 'r' or s == 'n' or s == 'b' or s == 'k' or s == 'q':
            return row, col

def best_move_function(board, bots, en_passant):
    global scores
    global blind
    global king_move
    global number_of_moves
    global black_move_count
    global game_moves
    global draws
    global wins
    global fifty_move_rule
    blind = 'false'
    black_king_row, black_king_col = find_king(board, 'b')
    checkmate = False
    checkmate2 = False
    bad_checkmate = False
    stalemate = False
    promotion = False
    good_left = False
    good_right = False
    tasks = []
    result_scores = {}
    result_lock = threading.Lock()
    previous_score = -6000
    rows = BOARD_ROWS
    cols = BOARD_COLS
    if board[0][0].lower() == 'r':
      start = True
    else:
      start = False
    opening_moves = ""
    move_number = 0
    if DEBUG_LOGS:
        print('GM:', game_moves)
    for number in range(len(game_moves) // 2):
        if move_number < len(game_moves):
            opening_moves += str(number + 1) + '. ' + game_moves[move_number] + ' '
            move_number += 1
            if move_number < len(game_moves):
                opening_moves += game_moves[move_number] + ' '
                move_number += 1
        else:
            break
    if DEBUG_LOGS:
        print('OM:', opening_moves)

    good_moves = [(6, 4, 4, 4, 'p', '0'), (6, 3, 4, 3, 'p', '0'), (7, 6, 5, 5, 'n', '0'), (7, 6, 5, 5, 'n', '0'), (5, 3, 1, 7, 'b', 'P'), (7, 5, 4, 2, 'b', '0'), (5, 5, 4, 3, 'n', 'P'), (4, 4, 3, 3, 'p', 'P')]
    openings = [#'1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. c3 dxc3 5. Nxc3 Bb4 6. Bc4 Nf6 7. e5 Ne4 8. Qd5',
                #'1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. c3 dxc3 5. Nxc3 Bb4 6. Bc4 d6 7. Qb3 Bxc3+ 8. bxc3 Qe7 9. 0-0 Nf6 10. e5 Nxe5 11. Nxe5 dxe5 12. Ba3 c5 13. Bb5+ Bd7 14. Bxd7+ Qxd7 15. Bxc5 Ne4 16. Be3 0-0 17. Rfd1',
                '1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. 0-0 Nxe4 5. Re1 Nd6 6. Bf1 f6 7. d4 Nf7 8. dxe5 fxe5 9. Nc3',
                '1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. 0-0 Nxe4 5. Re1 Nd6 6. Nxe5 Nxe5 7. Rxe5+ Be7 8. Bf1 0-0 9. d4 Bf6 10. Re1 Nf5 11. d5 d6 12. Nc3 h6 13. Ne4 Be5 14. c3 Bd7 15. a4 a5 16. Bd2 c6 17. dxc6 Bxc6 18. Bb5 Bxb5 19. axb5 Re8 20. Ng3 Nxg3 21. hxg3 Bf6 22. Qa4 Qd7 23. Rxe8+ Rxe8 24. Be3 Re5 25. Qxa5 Rxb5 26. Qa8+ Kh7 27. Qa4 Qf5 28. g4 Qe5 29. Ra2 Rd5 30. Qc2+ g6 31. Ra4 Qe6 32. Qb3 Bg5 33. Bxg5 b5 34. Ra7 hxg5 35. Kf1 Qe4 36. Rxf7+ Kh6 37. Re7 Qd3+ 38. Re2 b4 39. f3 Qd1+ 40. Qxd1 Rxd1+ 41. Re1 Rxe1+ 42. Kxe1 b3 43. Ke2 Kg7 44. Ke3 Kf6 45. Kd4 Ke6 46. Kc4 d5+ 47. Kxb3 Ke5 48. Kc2 d4 49. c4 Kd6 50. b4 Ke5 51. Kd3 Kf6  52. Kxd4 Kf7 53. b5 Ke6 54. Kc5 Ke7 55. b6 Ke6 56. b7',
                '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6 dxc6 5. 0-0 Qf6 6. d4 exd4 7. Bg5 Qd6 8. Nxd4 Be7 9. Be3 Nf6 10. f3',
                '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6 6. Be3 Bg7 7. f3 0-0 8. Qd2 Nc6 9. Bc4 Bd7 10. 0-0-0 Ne5 11. Bb3 Rc8 12. Kb1 Nc4 13. Bxc4 Rxc4 14. g4 Qa5 15. g5 Nh5 16. Nd5',
                '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6 6. Be3 Bg7 7. f3 0-0 8. Qd2 Nc6 9. Bc4 Bd7 10. 0-0-0 Ne5 11. Bb3 Qa5 12. Kb1 Rfc8 13. g4 b5 14. h4 b4 15. Nce2 Nc4 16. Bxc4 Rxc4 17. Bh6 Bxh6 18. Qxh6 Qe5 19. h5 g5 20. Nf5 Bxf5 21. Qxg5+ Bg6 22. Qxe5 dxe5 23. hxg6 fxg6 24. g5 Nh5 25. Rd7 (23...hxg6 24. Nc1)',
                '1. e4 c5 2. Nf3 Nc6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3',
                '1. e4 d5 2. exd5 Nf6 3. d4 Bg4 4. f3 Bf5 5. c4 e6 6. dxe6 Nc6 7. exf7+ Kxf7 8. Ne2 Bb4+ 9. Nbc3 Re8 10. Kf2',
                '1. e4 Nf6 2. e5 Nd5 3. d4 d6 4. c4 Nb6 5. f4 dxe5 6. fxe5 Nc6 7. Be3 Bf5 8. Nc3',
                '1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. Be2 0-0 6. h3 a5 7. Bg5 h6 8. Be3 e5 9. d5 Na6 10. Qc1 Nc5 11. Bxc5 dxc5 12. Qe3 b6 13. a4 ',
                '1. d4 d5 2. c4 c6 3. Nf3 Nf6 4. Nc3 dxc4 5. a4 Bf5 6. Ne5',
                '1. e4 e6 2. d4 d5 3. Nc3 Nf6 4. e5 Nfd7 5. f4 c5 6. Nf3 Nc6 7. Be3 cxd4 8. Nxd4 Bc5 9. Qd2 Bxd4 10. Bxd4 Nxd4 11. Qxd4 Qb6 12. Nb5',
                '1. e4 f5 2. exf5 d5 3. Qh5+ g6 4. fxg6 Kd7 5. Qxd5+',
                '1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5 (4...Nf6 5. Nxf6+ exf6 6. c3) 5. Ng3 Bg6 6. h4 h6 7. Nf3 Nd7 8. h5 Bh7 9. Bd3 Bxd3 10. Qxd3 e6 11. Bf4',
                '1. e4 d6 2. d4 Nf6 3. Nc3 g6 4.f4',
                '1. e4 f6 2. d4 g5 3. Qh5',
                '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6 6. Be3 Bg7 7. f3 Nc6 8. a3 Nxd4 9. Qxd4 0-0 10. 0-0-0 Ng4 11. Qd3 Nxe3 12. Qxe3 Bd7 13. Be2 Rc8 14. Nd5'
    ]
    if opening_moves != 'none':
        played_list = extract_moves(opening_moves)
        for opening in openings:
            next_move = opening_book_next_move(opening, played_list)
            if next_move is not None:
                raw_opening_move = next_move
                if next_move in {'0-0', 'O-O'}:
                    if can_castle(board, 'b', 'kingside'):
                        previous_score = score(board, 'w')
                        result_scores[('0-0')] = previous_score
                elif next_move in {'0-0-0', 'O-O-O'}:
                    if can_castle(board, 'b', 'queenside'):
                        previous_score = score(board, 'w')
                        result_scores[('0-0-0')] = previous_score
                elif len(clean_move(next_move)) == 5:
                    piece, from_row, from_col, to_row, to_col = extract_long_algebraic(next_move)
                    pos = str(from_col) + str(from_row)
                    row, col = pos_to_indices(pos)
                    pos = str(to_col) + str(to_row)
                    target_row, target_col = pos_to_indices(pos)
                    previous_score = score(board, 'w')
                    kp = _opening_book_key_piece(board, row, col, target_row, target_col, raw_opening_move)
                    result_scores[(row, col, target_row, target_col, kp)] = previous_score
                elif is_pawn_capture(next_move):
                    col, row = next_move[2], next_move[3]
                    from_col = pos_to_indices_col(next_move[0])
                    pos = str(col) + str(row)
                    to_row, to_col = pos_to_indices(pos)
                    previous_score = score(board, 'w')
                    kp = _opening_book_key_piece(board, to_row+1, from_col, to_row, to_col, raw_opening_move)
                    result_scores[(to_row+1, from_col, to_row, to_col, kp)] = previous_score
                else:
                    next_move_clean = clean_move(next_move)
                    piece, to_col, to_row, disambig = parse_move(next_move_clean)
                    if piece and to_col and to_row and not disambig:
                        pos = str(to_col) + str(to_row)
                        row, col = pos_to_indices(pos)
                        from_row, from_col = convert_move(board, row, col, piece.lower(), 'b')
                        if from_row is not None and from_col is not None:
                            previous_score = score(board, 'w')
                            kp = _opening_book_key_piece(
                                board, from_row, from_col, row, col, raw_opening_move
                            )
                            result_scores[(from_row, from_col, row, col, kp)] = previous_score
                    if piece and to_col and to_row and disambig:
                        pos = str(to_col) + str(to_row)
                        row, col = pos_to_indices(pos)
                        from_row = from_col = None

                        for r in range(8):
                            for c in range(8):
                                if board[r][c] != piece.lower():
                                    continue
                                if disambig in "abcdefgh" and indices_to_pos_col(c) != disambig:
                                    continue
                                if disambig in "12345678" and str(r + 1) != disambig:
                                    continue

                                dr = row - r
                                dc = col - c
                                ok = False

                                if piece.lower() == 'n':
                                    ok = (abs(dr), abs(dc)) in {(2, 1), (1, 2)}
                                elif piece.lower() == 'k':
                                    ok = max(abs(dr), abs(dc)) == 1
                                elif piece.lower() in {'r', 'b', 'q'}:
                                    if piece.lower() == 'r':
                                        ok = (dr == 0 or dc == 0)
                                    elif piece.lower() == 'b':
                                        ok = abs(dr) == abs(dc)
                                    else:
                                        ok = (dr == 0 or dc == 0 or abs(dr) == abs(dc))
                                    if ok:
                                        step_r = 0 if dr == 0 else (1 if dr > 0 else -1)
                                        step_c = 0 if dc == 0 else (1 if dc > 0 else -1)
                                        rr, cc = r + step_r, c + step_c
                                        while (rr, cc) != (row, col):
                                            if board[rr][cc] != '0':
                                                ok = False
                                                break
                                            rr += step_r
                                            cc += step_c

                                if ok:
                                    from_row, from_col = r, c
                                    break
                            if from_row is not None:
                                break

                        if from_row is not None and from_col is not None:
                            if board[from_row][from_col] == piece.lower():
                                previous_score = score(board, 'w')
                                kp = _opening_book_key_piece(board, from_row, from_col, row, col, raw_opening_move)
                                result_scores[(from_row, from_col, row, col, kp)] = previous_score
                break
    elif start:
        best_options = [(6, 4, 4, 4, 'p')]
        previous_score = score(board, 'b')
        result_scores[random.choice(best_options)] = previous_score

    if not result_scores:
        for row in rows:
            for col in cols:
                piece = board[row][col]
                if piece == 'p':
                    directions = [1, 2, 3, 4]
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        if direction == 1 and row == 6 and board[row-2][col] == '0' and board[row-1][col] == '0':
                            good_right = False
                            good_left = False
                            if col > 0:
                                if board[row-2][col-1] != 'P':
                                    good_left = True
                            else:
                                good_left = True
                            if col < 7:
                                if board[row-2][col+1] != 'P':
                                    good_right = True
                            else:
                                good_right = True
                            if good_right and good_left:
                                new_col = col
                                new_row = row-2
                                captured_piece = '0'
                                new_board = [r[:] for r in board]
                                key_args = (new_board, row, col, new_row, new_col, good_moves, piece, black_king_row, black_king_col, captured_piece, position_history)
                                tasks.append(key_args)
                                #scores = evaluate_white(board, row, col, row-2, col, good_moves, scores, piece, black_king_row, black_king_col, '0', position_history)

                        elif direction == 2 and row > 0 and board[row-1][col] == '0':
                            new_col = col
                            new_row = row-1
                            captured_piece = '0'
                            promotion_choices = BLACK_PROMOTION_PIECES if new_row == 0 else ('p',)
                            for promoted_piece in promotion_choices:
                                new_board = [r[:] for r in board]
                                key_args = (new_board, row, col, new_row, new_col, good_moves, promoted_piece, black_king_row, black_king_col, captured_piece, position_history)
                                tasks.append(key_args)

                        elif direction == 3 and row > 0 and col > 0 and board[row-1][col-1] in WHITE_PIECES:
                            captured_piece = board[row-1][col-1]
                            new_col = col-1
                            new_row = row-1
                            promotion_choices = BLACK_PROMOTION_PIECES if new_row == 0 else ('p',)
                            for promoted_piece in promotion_choices:
                                new_board = [r[:] for r in board]
                                key_args = (new_board, row, col, new_row, new_col, good_moves, promoted_piece, black_king_row, black_king_col, captured_piece, position_history)
                                tasks.append(key_args)

                        elif direction == 3 and row == 3 and col > 0 and board[row][col-1] == 'P' and en_passant == col-1:
                            board[row][col-1] = '0'
                            board[row][col] = '0'
                            board[row-1][col-1] = 'p'
                            if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time = best_move_player(board)
                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                    white_king_row, white_king_col = find_king(board, 'w')
                                    if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        checkmate = True
                                    else:
                                        stalemate = True
                                if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                    bad_checkmate = True
                                if not checkmate and not bad_checkmate and not stalemate:
                                    if best_piece != 'P':
                                      if board[target_row][target_col] in BLACK_PIECES:
                                        print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                      else:
                                        print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                    else:
                                        if board[target_row][target_col] in BLACK_PIECES:
                                          print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                        else:
                                          print(indices_to_pos(target_row, target_col))
                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                    best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2, score_time2 = best_move2(board)
                                    if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                        checkmate2 = True
                                    if not checkmate2:
                                        if best_piece2 != 'p':
                                            if board[target_row2][target_col2] in WHITE_PIECES:
                                              print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                            else:
                                              print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                        else:
                                            if board[target_row2][target_col2] in WHITE_PIECES:
                                              print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                            else:
                                              print(indices_to_pos(target_row2, target_col2))
                                        _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                        current_score = score(board, 'w')
                                        for move in good_moves:
                                            if (row, col, row-1, col-1, 'p', 'P') == move:
                                                current_score += 0.5
                                        print(current_score)
                                        print()
                                        _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                        _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                        if current_score > previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, row-1, col-1, 'en_passant_minus')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, row-1, col-1, 'en_passant_minus'))
                                elif checkmate:
                                    print_board(board)
                                    print('CHECKMATE! you lose')
                                    output = print_moves('b', number_of_moves, game_moves)
                                    print(output.rstrip(' '), end='')
                                    next_move = print_piece_move(board, piece, row, col, row-1, col-1, 'P', 'b')
                                    print(' ' + next_move + '#')
                                    return next_move
                                    #sys.exit()
                                elif bad_checkmate:
                                    current_score = -1000
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, row-1, col-1, 'p')]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, row-1, col-1, 'p'))
                            board[row][col] = 'p'
                            board[row][col-1] = 'P'
                            board[row-1][col-1] = '0'
                            checkmate = False
                            checkmate2 = False
                            bad_checkmate = False
                            stalemate = False

                        elif direction == 4 and row > 0 and col < 7 and board[row-1][col+1] in WHITE_PIECES:
                            captured_piece = board[row-1][col+1]
                            new_col = col+1
                            new_row = row-1
                            promotion_choices = BLACK_PROMOTION_PIECES if new_row == 0 else ('p',)
                            for promoted_piece in promotion_choices:
                                new_board = [r[:] for r in board]
                                key_args = (new_board, row, col, new_row, new_col, good_moves, promoted_piece, black_king_row, black_king_col, captured_piece, position_history)
                                tasks.append(key_args)

                        elif direction == 4 and row == 3 and col < 7 and board[row][col+1] == 'P' and en_passant == col+1:
                            board[row][col+1] = '0'
                            board[row][col] = '0'
                            board[row-1][col+1] = 'p'
                            if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time = best_move_player(board)
                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                    white_king_row, white_king_col = find_king(board, 'w')
                                    if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        checkmate = True
                                    else:
                                        stalemate = True
                                if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                    bad_checkmate = True
                                if not checkmate and not bad_checkmate and not stalemate:
                                    if best_piece != 'P':
                                      if board[target_row][target_col] in BLACK_PIECES:
                                        print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                      else:
                                        print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                    else:
                                        if board[target_row][target_col] in BLACK_PIECES:
                                          print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                        else:
                                          print(indices_to_pos(target_row, target_col))
                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                    best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2, score_time = best_move2(board)
                                    if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                        checkmate2 = True
                                    if not checkmate2:
                                        if best_piece2 != 'p':
                                            if board[target_row2][target_col2] in WHITE_PIECES:
                                              print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                            else:
                                              print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                        else:
                                            if board[target_row2][target_col2] in WHITE_PIECES:
                                              print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                            else:
                                              print(indices_to_pos(target_row2, target_col2))
                                        _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                        current_score = score(board, 'w')
                                        for move in good_moves:
                                            if (row, col, row-1, col+1, 'p', 'P') == move:
                                                current_score += 0.5
                                        print(current_score)
                                        print()
                                        _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                        _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                        if current_score > previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, row-1, col+1, 'en_passant_plus')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, row-1, col+1, 'en_passant_plus'))
                                elif checkmate:
                                    print_board(board)
                                    print('CHECKMATE! you lose')
                                    output = print_moves('b', number_of_moves, game_moves)
                                    print(output.rstrip(' '), end='')
                                    next_move = print_piece_move(board, piece, row, col, row-1, col+1, 'P', 'b')
                                    print(' ' + next_move + '#')
                                    return next_move
                                    #sys.exit()
                                elif bad_checkmate:
                                    current_score = -1000
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, row-1, col+1, 'p')]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, row-1, col+1, 'p'))
                            board[row][col] = 'p'
                            board[row][col+1] = 'P'
                            board[row-1][col+1] = '0'
                            checkmate = False
                            checkmate2 = False
                            bad_checkmate = False
                            stalemate = False


                elif piece == 'n':
                    directions = KNIGHT_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        new_row = row + direction[0]
                        new_col = col + direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                captured_piece = board[new_row][new_col]
                                new_board = [r[:] for r in board]
                                key_args = (new_board, row, col, new_row, new_col, good_moves, piece, black_king_row, black_king_col, captured_piece, position_history)
                                tasks.append(key_args)
                                #scores = evaluate_white(board, row, col, new_row, new_col, good_moves, scores, piece, black_king_row, black_king_col, captured_piece, position_history)


                elif piece == 'b':
                    directions = BISHOP_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                    captured_piece = board[new_row][new_col]
                                    new_board = [r[:] for r in board]
                                    key_args = (new_board, row, col, new_row, new_col, good_moves, piece, black_king_row, black_king_col, captured_piece, position_history)
                                    tasks.append(key_args)
                                    #scores = evaluate_white(board, row, col, new_row, new_col, good_moves, scores, piece, black_king_row, black_king_col, captured_piece, position_history)

                                else:
                                    break
                                if board[new_row][new_col] == 'P' or board[new_row][new_col] == 'N' or board[new_row][new_col] == 'B' or board[new_row][new_col] == 'R' or board[new_row][new_col] == 'Q':
                                    break
                            else:
                                break

                elif piece == 'r':
                    directions = ROOK_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                    captured_piece = board[new_row][new_col]
                                    new_board = [r[:] for r in board]
                                    key_args = (new_board, row, col, new_row, new_col, good_moves, piece, black_king_row, black_king_col, captured_piece, position_history)
                                    tasks.append(key_args)
                                    #scores = evaluate_white(board, row, col, new_row, new_col, good_moves, scores, piece, black_king_row, black_king_col, captured_piece, position_history)

                                else:
                                    break
                                if board[new_row][new_col] == 'P' or board[new_row][new_col] == 'N' or board[new_row][new_col] == 'B' or board[new_row][new_col] == 'R' or board[new_row][new_col] == 'Q':
                                    break
                            else:
                                break

                elif piece == 'q':
                    directions = QUEEN_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                    captured_piece = board[new_row][new_col]
                                    new_board = [r[:] for r in board]
                                    key_args = (new_board, row, col, new_row, new_col, good_moves, piece, black_king_row, black_king_col, captured_piece, position_history)
                                    tasks.append(key_args)
                                    #scores = evaluate_white(board, row, col, new_row, new_col, good_moves, scores, piece, black_king_row, black_king_col, captured_piece, position_history)

                                else:
                                    break
                                if board[new_row][new_col] == 'P' or board[new_row][new_col] == 'N' or board[new_row][new_col] == 'B' or board[new_row][new_col] == 'R' or board[new_row][new_col] == 'Q':
                                    break
                            else:
                                break

                elif piece == 'k':
                    directions = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1), '0-0', '0-0-0']
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        if direction not in {'0-0', '0-0-0'}:
                            new_row = row + direction[0]
                            new_col = col + direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                    captured_piece = board[new_row][new_col]
                                    new_board = [r[:] for r in board]
                                    key_args = (new_board, row, col, new_row, new_col, good_moves, piece, black_king_row, black_king_col, captured_piece, position_history)
                                    tasks.append(key_args)
                                    #scores = evaluate_white(board, row, col, new_row, new_col, good_moves, scores, piece, black_king_row, black_king_col, captured_piece, position_history)
                        else:
                            if direction == '0-0' and can_castle(board, 'b', 'kingside'):
                                new_board = [r[:] for r in board]
                                key_args = (new_board, None, None, None, None, good_moves, '0-0', black_king_row, black_king_col, None, position_history)
                                tasks.append(key_args)
                            elif direction == '0-0-0' and can_castle(board, 'b', 'queenside'):
                                new_board = [r[:] for r in board]
                                key_args = (new_board, None, None, None, None, good_moves, '0-0-0', black_king_row, black_king_col, None, position_history)
                                tasks.append(key_args)
        # Multiprocessing inside a web request is usually a net loss on shared hosting
        # (process spawn + pickling). Default to sequential.
        if not ENABLE_MULTIPROCESSING:
            results = [evaluate_chunks(tasks)]
        else:
            # Optimize multiprocessing - only use if tasks are numerous enough to justify overhead
            cpu_count = os.cpu_count() or 4

            # For small task lists, process sequentially (multiprocessing overhead not worth it)
            if len(tasks) < max(2, cpu_count // 2):
                results = [evaluate_chunks(tasks)]
            else:
                # Efficient chunking: divide tasks evenly across processes
                chunk_size = max(1, len(tasks) // cpu_count)
                chunks = [tasks[i*chunk_size:(i+1)*chunk_size] for i in range(cpu_count)]
                # Handle remainder
                if len(tasks) % cpu_count:
                    chunks[-1].extend(tasks[cpu_count*chunk_size:])

                # Use context manager for automatic cleanup
                with Pool(processes=cpu_count) as pool:
                    results = pool.map(evaluate_chunks, chunks)

        result_scores = {}
        # Optimized: process results more efficiently
        for chunk_result in results:
            if chunk_result:
                for key, scoring in chunk_result:
                    if key:
                        result_scores[key] = scoring
    forced_qxd4 = _forced_qxd4_after_opening_nxd4()
    if forced_qxd4:
        try:
            players_turn(board, forced_qxd4, forced_qxd4)
        except ValueError:
            if not game_moves or str(game_moves[-1]).strip() != forced_qxd4:
                game_moves.append(forced_qxd4)
                number_of_moves += 1
        print('MP:', forced_qxd4)
        return forced_qxd4
    if result_scores:
        best_move = _pick_best_move_from_scores(result_scores, pick_lowest_score=False)
        previous_score = max(result_scores.values())
        if best_move != '0-0' and best_move != '0-0-0':
            best_row, best_col, target_row, target_col, best_piece = best_move
            if best_piece == 'en_passant_minus':
                board[target_row][target_col] = 'p'
                board[best_row][best_col] = '0'
                board[best_row][best_col-1] = '0'
                if blind != 'y':
                    print_board(board)
                    print()
                move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col)
                print(move_played)
            elif best_piece == 'en_passant_plus':
                board[target_row][target_col] = 'p'
                board[best_row][best_col] = '0'
                board[best_row][best_col+1] = '0'
                if blind != 'y':
                    print_board(board)
                    print()
                move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col)
                print(move_played)
            else:
                captured_piece = board[target_row][target_col]
                piece = board[target_row][target_col]
                source_piece = board[best_row][best_col]
                board_before = fast_copy_board(board)
                board[best_row][best_col] = '0'
                board[target_row][target_col] = best_piece
                if blind != 'y':
                    print_board(board)
                    print()
                if best_piece == 'k':
                    king_move = 1
                white_king_row, white_king_col = find_king(board, 'w')
                if _is_black_pawn_promotion_move(best_row, source_piece, target_row):
                    promotion_piece = best_piece if best_piece in BLACK_PROMOTION_PIECES else 'q'
                    board[target_row][target_col] = promotion_piece
                    if blind != 'y':
                        print_board(board)
                        print()
                    if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                        if piece in WHITE_PIECES:
                            move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + '=' + promotion_piece.upper() + '+'
                            print(move_played)
                        else:
                            move_played = indices_to_pos(target_row, target_col) + '=' + promotion_piece.upper() + '+'
                            print(move_played)
                    else:
                        if piece in WHITE_PIECES:
                            move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + '=' + promotion_piece.upper()
                            print(move_played)
                        else:
                            move_played = indices_to_pos(target_row, target_col) + '=' + promotion_piece.upper()
                            print(move_played)
                    en_passant = 'false'
                else:
                    if is_protected_piece(board, target_row, target_col, best_piece):
                        disambiguation = get_move_disambiguation(board_before, best_piece, best_row, best_col, target_row, target_col)
                        if piece in WHITE_PIECES:
                            move_played = best_piece.upper() + disambiguation + 'x' + indices_to_pos(target_row, target_col)
                        else:
                            move_played = best_piece.upper() + disambiguation + indices_to_pos(target_row, target_col)
                        if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                            move_played += '+'
                        print(move_played)
                        en_passant = 'false'
                    else:
                        if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                            if best_piece != 'p':
                                  if piece in WHITE_PIECES:
                                    move_played = best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + '+'
                                    print(move_played)
                                  else:
                                    move_played = best_piece.upper() + indices_to_pos(target_row, target_col) + '+'
                                    print(move_played)
                            else:
                                  if piece in WHITE_PIECES:
                                    move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + '+'
                                    print(move_played)
                                  else:
                                    move_played = indices_to_pos(target_row, target_col) + '+'
                                    print(move_played)
                        else:
                            if best_piece != 'p':
                                  if piece in WHITE_PIECES:
                                    move_played = best_piece.upper() + 'x' + indices_to_pos(target_row, target_col)
                                    print(move_played)
                                  else:
                                    move_played = best_piece.upper() + indices_to_pos(target_row, target_col)
                                    print(move_played)
                            else:
                                  if piece in WHITE_PIECES:
                                    move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col)
                                    print(move_played)
                                  else:
                                    move_played = indices_to_pos(target_row, target_col)
                                    print(move_played)
                        if best_piece == 'p' and best_row == 6 and target_row == 4:
                            en_passant = best_col
                        else:
                            en_passant = 'false'
        if best_move == '0-0':
            en_passant = 'false'
            castled = True
            move_played = '0-0'
            king_move = 1
            board[7][4] = '0'
            board[7][7] = '0'
            board[7][6] = 'k'
            board[7][5] = 'r'
            if blind != 'y':
                print_board(board)
                print()
            print('0-0')
        elif best_move == '0-0-0':
            en_passant = 'false'
            castled = True
            king_move = 1
            move_played = '0-0-0'
            board[7][4] = '0'
            board[7][0] = '0'
            board[7][2] = 'k'
            board[7][3] = 'r'
            if blind != 'y':
                print_board(board)
                print()
            print('0-0-0')
        if blind != 'y':
            print(previous_score)
            print()
        game_moves.append(move_played)
        number_of_moves += 1
        output = print_moves('w', number_of_moves, game_moves)
        if blind != 'y':
            print(output)
        is_draw(board)
        # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
        pos_hash = board_to_hash(board)
        position_history[pos_hash] += 1
        if position_history[pos_hash] >= 3:
            print('Draw by Repetition')
        fifty_move_rule += 1
        if best_move not in {'0-0-0', '0-0'}:
            if best_piece in {'p', 'en_passant_minus', 'en_passant_plus'} or best_piece in BLACK_PROMOTION_PIECES or 'x' in move_played:
                fifty_move_rule = 0
        if fifty_move_rule >= 50:
            print('Draw by 50-Move Rule')
            #sys.exit()
        print('MP:', move_played)
        return move_played


def best_move_player(board):
    white_king_row, white_king_col = find_king(board, 'w')
    checkmate = False
    promotion = False
    score_time = 0
    previous_score = 6000
    best_moves = []
    rows = BOARD_ROWS
    cols = BOARD_COLS

    for row in rows:
        row_data = board[row]
        for col in cols:
            piece = row_data[col]
            if piece == 'P':
                # OPTIMIZATION: Fixed order - captures first (3,4), then advances (1,2) for better move ordering
                directions = [3, 4, 1, 2]
                for direction in directions:
                    if direction == 1 and row == 1 and board[row+2][col] == '0' and board[row+1][col] == '0':
                        board[row][col] = '0'
                        board[row+2][col] = 'P'
                        if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                            best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time2 = best_move2(board)
                            score_time += score_time2
                            if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                checkmate = True
                                # debug removed
                            if not checkmate:
                                _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                current_score = score(board, 'w')
                                score_time += 0
                                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                if current_score < previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, row+2, col, 'P')]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, row+2, col, 'P'))
                                    if best_piece != 'p':
                                      if board[target_row][target_col] in WHITE_PIECES:
                                        analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                      else:
                                        analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                    else:
                                        if board[target_row][target_col] in WHITE_PIECES:
                                          analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                        else:
                                          analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                            else:
                                board[row][col] = 'P'
                                board[row+2][col] = '0'
                                checkmate = False
                                return '2', '2', '2', '2', '2', '2', False, score_time
                        board[row][col] = 'P'
                        board[row+2][col] = '0'
                        checkmate = False

                    elif direction == 2 and row < 7 and board[row+1][col] == '0':
                        board[row][col] = '0'
                        promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                        for promoted_piece in promotion_choices:
                            board[row+1][col] = promoted_piece
                            if row + 1 == 7:
                                promotion = True
                            if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time2 = best_move2(board)
                                score_time += score_time2
                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                    checkmate = True
                                if not checkmate:
                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                    current_score = score(board, 'w')
                                    score_time += 0
                                    _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, row+1, col, promoted_piece)]
                                        if best_piece != 'p':
                                          if board[target_row][target_col] in WHITE_PIECES:
                                            analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                        else:
                                          if board[target_row][target_col] in WHITE_PIECES:
                                            analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, row+1, col, promoted_piece))
                                else:
                                    board[row][col] = 'P'
                                    board[row+1][col] = '0'
                                    checkmate = False
                                    return '2', '2', '2', '2', '2', '2', False, score_time
                        board[row][col] = 'P'
                        board[row+1][col] = '0'
                        checkmate = False

                    elif direction == 3 and row < 7 and col > 0 and board[row+1][col-1] in BLACK_PIECES:
                        captured_piece = board[row+1][col-1]
                        board[row][col] = '0'
                        promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                        for promoted_piece in promotion_choices:
                            board[row+1][col-1] = promoted_piece
                            if row + 1 == 7:
                                promotion = True
                            if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time2 = best_move2(board)
                                score_time += score_time2
                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                    checkmate = True
                                if not checkmate:
                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                    current_score = score(board, 'w')
                                    score_time += 0
                                    _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, row+1, col-1, promoted_piece)]
                                        if best_piece != 'p':
                                          if board[target_row][target_col] in WHITE_PIECES:
                                            analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                        else:
                                          if board[target_row][target_col] in WHITE_PIECES:
                                            analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, row+1, col-1, promoted_piece))
                                else:
                                    board[row][col] = 'P'
                                    board[row+1][col-1] = captured_piece
                                    checkmate = False
                                    return '2', '2', '2', '2', '2', '2', False, score_time
                        board[row][col] = 'P'
                        board[row+1][col-1] = captured_piece
                        checkmate = False

                    elif direction == 4 and row > 0 and col < 7 and board[row+1][col+1] in BLACK_PIECES:
                        captured_piece = board[row+1][col+1]
                        board[row][col] = '0'
                        promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                        for promoted_piece in promotion_choices:
                            board[row+1][col+1] = promoted_piece
                            if row + 1 == 7:
                                promotion = True
                            if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time2 = best_move2(board)
                                score_time += score_time2
                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                    checkmate = True
                                if not checkmate:
                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                    current_score = score(board, 'w')
                                    score_time += 0
                                    _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, row+1, col+1, promoted_piece)]
                                        if best_piece != 'p':
                                          if board[target_row][target_col] in WHITE_PIECES:
                                            analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                        else:
                                          if board[target_row][target_col] in WHITE_PIECES:
                                            analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, row+1, col+1, promoted_piece))
                                else:
                                    board[row][col] = 'P'
                                    board[row+1][col+1] = captured_piece
                                    checkmate = False
                                    return '2', '2', '2', '2', '2', '2', False, score_time
                        board[row][col] = 'P'
                        board[row+1][col+1] = captured_piece
                        checkmate = False

            elif piece == 'N':
                directions = KNIGHT_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                            captured_piece = board[new_row][new_col]
                            board[row][col] = '0'
                            board[new_row][new_col] = 'N'
                            # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                            pos_hash = board_to_hash(board)
                            position_history[pos_hash] += 1
                            if position_history[pos_hash] >= 3:
                                current_score = 0.25
                                if current_score < previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, new_row, new_col, piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, new_row, new_col, piece))
                            else:
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time2 = best_move2(board)
                                    score_time += score_time2
                                    if draw:
                                        current_score = 0.25
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, piece)]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, piece))
                                    else:
                                        if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                            checkmate = True
                                            # debug removed
                                        if not checkmate:
                                            _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                            current_score = score(board, 'w')
                                            score_time += 0
                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                            if current_score < previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, new_row, new_col, 'N')]
                                                if best_piece != 'p':
                                                  if board[target_row][target_col] in WHITE_PIECES:
                                                    analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                  else:
                                                    analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                else:
                                                    if board[target_row][target_col] in WHITE_PIECES:
                                                      analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                      analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, new_row, new_col, 'N'))
                                        else:
                                            board[row][col] = 'N'
                                            board[new_row][new_col] = captured_piece
                                            checkmate = False
                                            return '2', '2', '2', '2', '2', '2', False, score_time
                            board[row][col] = 'N'
                            board[new_row][new_col] = captured_piece
                            checkmate = False
                            position_history[pos_hash] -= 1

            elif piece == 'B':
                directions = BISHOP_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'B'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = 0.25
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time2 = best_move2(board)
                                        score_time += score_time2
                                        if draw:
                                            current_score = 0.25
                                            if current_score < previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, new_row, new_col, piece)]
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, new_row, new_col, piece))
                                        else:
                                            if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                checkmate = True
                                                # debug removed
                                            if not checkmate:
                                                _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                                current_score = score(board, 'w')
                                                score_time += 0
                                                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                if current_score < previous_score:
                                                    previous_score = current_score
                                                    best_moves = [(row, col, new_row, new_col, 'B')]
                                                    if best_piece != 'p':
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                      else:
                                                        analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                        if board[target_row][target_col] in WHITE_PIECES:
                                                          analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                        else:
                                                          analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                                elif current_score == previous_score:
                                                    best_moves.append((row, col, new_row, new_col, 'B'))
                                            else:
                                                board[row][col] = 'B'
                                                board[new_row][new_col] = captured_piece
                                                checkmate = False
                                                return '2', '2', '2', '2', '2', '2', False, score_time
                                board[row][col] = 'B'
                                board[new_row][new_col] = captured_piece
                                checkmate = False
                                position_history[pos_hash] -= 1

                            else:
                                break
                            if board[new_row][new_col] == 'p' or board[new_row][new_col] == 'n' or board[new_row][new_col] == 'b' or board[new_row][new_col] == 'r' or board[new_row][new_col] == 'q':
                                break
                        else:
                            break

            elif piece == 'R':
                directions = ROOK_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'R'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = 0.25
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time2 = best_move2(board)
                                        score_time += score_time2
                                        if draw:
                                            current_score = 0.25
                                            if current_score < previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, new_row, new_col, piece)]
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, new_row, new_col, piece))
                                        else:
                                            if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                checkmate = True
                                                # debug removed
                                            if not checkmate:
                                                if best_piece != 'p':
                                                  if board[target_row][target_col] in WHITE_PIECES:
                                                    analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                  else:
                                                    analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                else:
                                                    if board[target_row][target_col] in WHITE_PIECES:
                                                      analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                      analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                                _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                                current_score = score(board, 'w')
                                                score_time += 0
                                                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                if current_score < previous_score:
                                                    previous_score = current_score
                                                    best_moves = [(row, col, new_row, new_col, 'R')]
                                                    if best_piece != 'p':
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                      else:
                                                        analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                        if board[target_row][target_col] in WHITE_PIECES:
                                                          analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                        else:
                                                          analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                                elif current_score == previous_score:
                                                    best_moves.append((row, col, new_row, new_col, 'R'))
                                            else:
                                                board[row][col] = 'R'
                                                board[new_row][new_col] = captured_piece
                                                checkmate = False
                                                return '2', '2', '2', '2', '2', '2', False, score_time
                                board[row][col] = 'R'
                                board[new_row][new_col] = captured_piece
                                checkmate = False
                                position_history[pos_hash] -= 1
                            else:
                                break
                            if board[new_row][new_col] == 'p' or board[new_row][new_col] == 'n' or board[new_row][new_col] == 'b' or board[new_row][new_col] == 'r' or board[new_row][new_col] == 'q':
                                break
                        else:
                            break

            elif piece == 'Q':
                directions = QUEEN_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'Q'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = 0.25
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time2 = best_move2(board)
                                        score_time += score_time2
                                        if draw:
                                            current_score = 0.25
                                            if current_score < previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, new_row, new_col, piece)]
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, new_row, new_col, piece))
                                        else:
                                            if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                checkmate = True
                                                # debug removed
                                            if not checkmate:
                                                _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                                current_score = score(board, 'w')
                                                score_time += 0
                                                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                if current_score < previous_score:
                                                    previous_score = current_score
                                                    best_moves = [(row, col, new_row, new_col, 'Q')]
                                                    if best_piece != 'p':
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                      else:
                                                        analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                        if board[target_row][target_col] in WHITE_PIECES:
                                                          analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                        else:
                                                          analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                                elif current_score == previous_score:
                                                    best_moves.append((row, col, new_row, new_col, 'Q'))
                                            else:
                                                board[row][col] = 'Q'
                                                board[new_row][new_col] = captured_piece
                                                checkmate = False
                                                return '2', '2', '2', '2', '2', '2', False, score_time
                                board[row][col] = 'Q'
                                board[new_row][new_col] = captured_piece
                                checkmate = False
                                position_history[pos_hash] -= 1
                            else:
                                break
                            if board[new_row][new_col] == 'p' or board[new_row][new_col] == 'n' or board[new_row][new_col] == 'b' or board[new_row][new_col] == 'r' or board[new_row][new_col] == 'q':
                                break
                        else:
                            break

            elif piece == 'K':
                directions = QUEEN_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                            captured_piece = board[new_row][new_col]
                            board[row][col] = '0'
                            board[new_row][new_col] = 'K'
                            # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                            pos_hash = board_to_hash(board)
                            position_history[pos_hash] += 1
                            if position_history[pos_hash] >= 3:
                                current_score = 0.25
                                if current_score < previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, new_row, new_col, piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, new_row, new_col, piece))
                            else:
                                white_king_row, white_king_col = find_king(board, 'w')
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    best_row, best_col, target_row, target_col, best_piece, captured, draw, score_time2 = best_move2(board)
                                    score_time += score_time2
                                    if draw:
                                        current_score = 0.25
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, piece)]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, piece))
                                    else:
                                        if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                            checkmate = True
                                        if not checkmate:
                                            _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                            current_score = score(board, 'w')
                                            score_time += 0
                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                            if current_score < previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, new_row, new_col, 'K')]
                                                if best_piece != 'p':
                                                  if board[target_row][target_col] in WHITE_PIECES:
                                                    analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                  else:
                                                    analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                else:
                                                    if board[target_row][target_col] in WHITE_PIECES:
                                                      analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                      analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, new_row, new_col, 'K'))
                                        else:
                                            board[row][col] = 'K'
                                            board[new_row][new_col] = captured_piece
                                            checkmate = False
                                            white_king_row, white_king_col = find_king(board, 'w')
                                            return '2', '2', '2', '2', '2', '2', False, score_time
                            board[row][col] = 'K'
                            board[new_row][new_col] = captured_piece
                            checkmate = False
                            white_king_row, white_king_col = find_king(board, 'w')
                            position_history[pos_hash] -= 1

    if best_moves:
        best_move = random.choice(best_moves)
        best_row, best_col, target_row, target_col, best_piece = best_move
        captured_piece = board[target_row][target_col]
        # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
        pos_hash = board_to_hash(board)
        position_history[pos_hash] += 1
        if position_history[pos_hash] >= 3:
            draw = True
        else:
            draw = False
        position_history[pos_hash] -= 1
        return best_row, best_col, target_row, target_col, best_piece, captured_piece, draw, score_time
    else:
        return '1', '1', '1', '1', '1', '1', False, score_time

def best_move2(board):
    black_king_row, black_king_col = find_king(board, 'b')
    promotion = False
    previous_score = -6000
    best_moves = []
    score_time = 0
    rows = BOARD_ROWS
    cols = BOARD_COLS

    for row in rows:
        row_data = board[row]
        for col in cols:
            piece = row_data[col]
            if piece == 'p':
                # OPTIMIZATION: Fixed order - captures first (3,4), then advances (1,2) for better move ordering
                directions = [3, 4, 1, 2]
                for direction in directions:
                    if direction == 1 and row == 6 and board[row-2][col] == '0' and board[row-1][col] == '0':
                        board[row][col] = '0'
                        board[row-2][col] = 'p'
                        if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                            current_score = score(board, 'w')
                            score_time += 0
                            if current_score > previous_score:
                                previous_score = current_score
                                best_moves = [(row, col, row-2, col, 'p')]
                            elif current_score == previous_score:
                                best_moves.append((row, col, row-2, col, 'p'))
                        board[row][col] = 'p'
                        board[row-2][col] = '0'

                    elif direction == 2 and row > 0 and board[row-1][col] == '0':
                        board[row][col] = '0'
                        promotion_choices = BLACK_PROMOTION_PIECES if row - 1 == 0 else ('p',)
                        for promoted_piece in promotion_choices:
                            board[row-1][col] = promoted_piece
                            if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                current_score = score(board, 'w')
                                score_time += 0
                                if current_score > previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, row-1, col, promoted_piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, row-1, col, promoted_piece))
                        board[row][col] = 'p'
                        board[row-1][col] = '0'

                    elif direction == 3 and row > 0 and col > 0 and board[row-1][col-1] in WHITE_PIECES:
                        captured_piece = board[row-1][col-1]
                        board[row][col] = '0'
                        promotion_choices = BLACK_PROMOTION_PIECES if row - 1 == 0 else ('p',)
                        for promoted_piece in promotion_choices:
                            board[row-1][col-1] = promoted_piece
                            if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                current_score = score(board, 'w')
                                score_time += 0
                                if current_score > previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, row-1, col-1, promoted_piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, row-1, col-1, promoted_piece))
                        board[row][col] = 'p'
                        board[row-1][col-1] = captured_piece

                    elif direction == 4 and row > 0 and col < 7 and board[row-1][col+1] in WHITE_PIECES:
                        captured_piece = board[row-1][col+1]
                        board[row][col] = '0'
                        promotion_choices = BLACK_PROMOTION_PIECES if row - 1 == 0 else ('p',)
                        for promoted_piece in promotion_choices:
                            board[row-1][col+1] = promoted_piece
                            if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                current_score = score(board, 'w')
                                score_time += 0
                                if current_score > previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, row-1, col+1, promoted_piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, row-1, col+1, promoted_piece))
                        board[row][col] = 'p'
                        board[row-1][col+1] = captured_piece

            elif piece == 'n':
                directions = KNIGHT_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                            captured_piece = board[new_row][new_col]
                            board[row][col] = '0'
                            board[new_row][new_col] = 'n'
                            # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                            pos_hash = board_to_hash(board)
                            position_history[pos_hash] += 1
                            if position_history[pos_hash] >= 3:
                                current_score = -0.25
                                if current_score > previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, new_row, new_col, piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, new_row, new_col, piece))
                            else:
                                if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                    current_score = score(board, 'w')
                                    score_time += 0
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, 'n')]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, 'n'))
                            board[row][col] = 'n'
                            board[new_row][new_col] = captured_piece
                            position_history[pos_hash] -= 1


            elif piece == 'b':
                directions = BISHOP_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'b'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = -0.25
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                        current_score = score(board, 'w')
                                        score_time += 0
                                        if current_score > previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, 'b')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, 'b'))
                                board[row][col] = 'b'
                                board[new_row][new_col] = captured_piece
                                position_history[pos_hash] -= 1
                            else:
                                break
                            if board[new_row][new_col] == 'P' or board[new_row][new_col] == 'N' or board[new_row][new_col] == 'B' or board[new_row][new_col] == 'R' or board[new_row][new_col] == 'Q':
                                break
                        else:
                            break

            elif piece == 'r':
                directions = ROOK_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'r'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = -0.25
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                        current_score = score(board, 'w')
                                        score_time += 0
                                        if current_score > previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, 'r')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, 'r'))
                                board[row][col] = 'r'
                                board[new_row][new_col] = captured_piece
                                position_history[pos_hash] -= 1
                            else:
                                break
                            if board[new_row][new_col] == 'P' or board[new_row][new_col] == 'N' or board[new_row][new_col] == 'B' or board[new_row][new_col] == 'R' or board[new_row][new_col] == 'Q':
                                break
                        else:
                            break

            elif piece == 'q':
                directions = QUEEN_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'q'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = -0.25
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                        current_score = score(board, 'w')
                                        score_time += 0
                                        if current_score > previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, 'q')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, 'q'))
                                board[row][col] = 'q'
                                board[new_row][new_col] = captured_piece
                                position_history[pos_hash] -= 1
                            else:
                                break
                            if board[new_row][new_col] == 'P' or board[new_row][new_col] == 'N' or board[new_row][new_col] == 'B' or board[new_row][new_col] == 'R' or board[new_row][new_col] == 'Q':
                                break
                        else:
                            break

            elif piece == 'k':
                directions = QUEEN_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                            captured_piece = board[new_row][new_col]
                            board[row][col] = '0'
                            board[new_row][new_col] = 'k'
                            # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                            pos_hash = board_to_hash(board)
                            position_history[pos_hash] += 1
                            if position_history[pos_hash] >= 3:
                                current_score = -0.25
                                if current_score > previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, new_row, new_col, piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, new_row, new_col, piece))
                            else:
                                black_king_row, black_king_col = find_king(board, 'b')
                                if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                    current_score = score(board, 'w')
                                    score_time += 0
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, 'k')]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, 'k'))
                            board[row][col] = 'k'
                            board[new_row][new_col] = captured_piece
                            black_king_row, black_king_col = find_king(board, 'b')
                            position_history[pos_hash] -= 1

    if best_moves:
        best_move = random.choice(best_moves)
        best_row2, best_col2, target_row2, target_col2, best_piece2 = best_move
        captured_piece2 = board[target_row2][target_col2]
        board[best_row2][best_col2] = '0'
        board[target_row2][target_col2] = best_piece2
        # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
        pos_hash = board_to_hash(board)
        position_history[pos_hash] += 1
        if position_history[pos_hash] >= 3:
            draw = True
        else:
            draw = False
        position_history[pos_hash] -= 1
        return best_row2, best_col2, target_row2, target_col2, best_piece2, captured_piece2, draw, score_time
    else:
        return '1', '1', '1', '1', '1', '1', False, score_time

def best_move_black(board, bots, en_passant):
    global blind
    global draws
    global wins
    global king_move_white
    global number_of_moves
    global white_move_count
    global fifty_move_rule
    global position_history
    global game_moves
    blind = 'false'
    white_king_row, white_king_col = find_king(board, 'w')
    checkmate = False
    checkmate2 = False
    bad_checkmate = False
    stalemate = False
    promotion = False
    good_left = False
    good_right = False
    previous_score = 6000
    best_moves = []
    rows = BOARD_ROWS
    cols = BOARD_COLS
    good_moves = [(0, 1, 2, 2, 'N', '0')]
    opening_moves = ""
    move_number = 0
    repeat = (len(game_moves) // 2) + 1
    for number in range(repeat):
        if move_number < len(game_moves):
            opening_moves += str(number + 1) + '. ' + game_moves[move_number] + ' '
            move_number += 1
            if move_number < len(game_moves):
                opening_moves += game_moves[move_number] + ' '
                move_number += 1
        else:
            break
    openings = ['1. e4 e5 2. Nf3 Nc6 3. d4 exd4 4. c3 dxc3 5. Nxc3 Bb4 6. Bc4 d6 7. Qb3 Bxc3+ 8. bxc3 Qe7 9. 0-0 Nf6 10. e5 Nxe5 11. Nxe5 dxe5 12. Ba3 c5 13. Bb5+ Bd7 14. Bxd7+ Qxd7 15. Bxc5 Ne4 16. Be3 0-0 17. Rfd1 Qc6',
                '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Bxc6 dxc6 5. 0-0 Qf6 6. d4 exd4 7. Bg5 Qd6 8. Nxd4 Be7 9. Be3 Nf6 10. f3 c5 11. Nb3 b6',
                '1. e4 e5 2. Nf3 Nc6 3. Bb5 Nf6 4. 0-0 Nxe4 5. Re1 Nd6 6. Nxe5 Nxe5 7. Rxe5+ Be7 8. Bf1 0-0 9. d4 Bf6',
                '1. e4 c5 2. Nf3 d6 3. d4 cxd4 4. Nxd4 Nf6 5. Nc3 g6 6. Be3 Bg7 7. f3 0-0 8. Qd2 Nc6 9. Bc4 Bd7 10. 0-0-0 Ne5 11. Bb3 Qa5 12. Kb1 Rfc8 13. g4 b5 14. h4 b4 15. Nce2 Nc4 16. Bxc4 Rxc4 17. Bh6 Bxh6 18. Qxh6 Qe5 19. h5 g5 20. Nf5 Bxf5 21. Qxg5+ Bg6 22. Qxe5 dxe5 23. hxg6 hxg6',
                '1. e4 c5 2. d4 cxd4 3. c3 dxc3 4. Nxc3 e6 5. Bc4 Nc6',
                '1. e4 d5 2. exd5 Nf6 3. d4 Bg4 4. f3 Bf5 5. c4 e6 6. dxe6 Nc6 7. exf7+ Kxf7 8. Be3 Bb4+ (8. Ne2 Nb4 9. Nbc3 Bc2) 9. Kf2 Re8 10. Nc3 Rxe3 11. Kxe3 Nxd4 (12. Kf2 Bc5 13. Na4 Bc2 14. Nxc5 Bxd1) (12. Qxd4 Qe7+ 13. Kf4 Nh5+ 14. Kxf5 Qe6+ 15. Kg5 Be7+ 16. Kxh5)',
                '1. e4 d5 2. exd5 Nf6 3. c4 e6 4. dxe6 Bxe6 5. d4 Bb4+ 6. Bd2 Qe7 (6. Nc3 Ne4)',
                '1. e4 d5 2. exd5 Nf6 3. Nc3 Nxd5 4. Bc4 c6 5. Qf3 e6',
                '1. e4 d5 2. exd5 Nf6 3. Bb5+ Nbd7 4. c4 a6 5. Ba4 b5',
                '1. c4 c5 2. g3 Nf6 3. Bg2 d5 4. cxd5 Nxd5 5. Nc3 Nc7 6. Nf3 Nc6 7. 0-0 e5 8. d3 Be7 9. Be3 0-0 10. Rc1 Bd7 11. Nd2 Rc8 12. Nc4 b5 13. Bxc6 Bxc6 14. Nxe5 Ba8 (9. Nd2 Bd7 10. Nc4 f6 11. f4 b5 12. Ne3 exf4 13. gxf4 0-0)',
                '1. c4 c5 2. g3 Nf6 3. Bg2 d5 4. cxd5 Nxd5 5. Nc3 Nc7 6. d3 e5 7. Be3 Be7 8. Rc1 Nd7 9. Nf3 0-0 10. 0-0 b6',
                '1. c4 c5 2. g3 Nf6 3. Bg2 d5 4. Nf3 Nc6 5. 0-0 d4 6. d3 e5',
                '1. c4 c5 2. Nc3 Nf6 3. e4 Nc6 4. g3 e6 5. Bg2 d5 6. exd5 exd5 7. Nxd5 Nxd5 8. cxd5 Nb4 9. d3 Bf5 10. Be4 Qe7 11. f3 0-0-0',
                '1. c4 c5 2. Nc3 Nf6 3. Nf3 Nc6 4. e3 d5 5. cxd5 Nxd5 6. Bb5 Nxc3 7. bxc3 Bd7 8. d4 e6 9. 0-0 Be7 10. e4 0-0',
                '1. c4 c5 2. Nc3 Nf6 3. Nf3 Nc6 4. d4 cxd4 5. Nxd4 e6 6. g3 Bc5 7. Nb3 Bb4 8. Bg2 d5 9. cxd5 Nxd5',
                '1. c4 c5 2. Nf3 Nf6 3. d4 cxd4 4. Nxd4 e6 5. g3 d5 6. Bg2 e5 7. Nf3 d4 8. 0-0 Nc6 9. e3 Be7 10. exd4 exd4 11. Bf4 0-0',
                '1. e4 Nf6 2. e5 Nd5 3. d4 d6 4. c4 Nb6 5. f4 dxe5 6. fxe5 Nc6 7. Be3 Bf5 8. Nc3 e6 9. Nf3 Bb4 10. Be2 0-0',
                '1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. Be2 0-0 6. h3 a5 7. Bg5 h6 8. Be3 e5 9. d5 Na6 10. Qc1 Nc5 11. Bxc5 dxc5 12. Qe3 b6 13. a4 Ne8',
                '1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. Nf3 0-0 6. Be2 Nbd7 7. 0-0 e5 8. Be3 Qe7 9. Qc2 c6 10. Rad1 h6 11. Rfe1 Ng4 12. Bc1 exd4 13. Nxd4 Nxf2 14. Kxf2 Qh4+ 15. g3 Qxh2+ 16. Ke3 h5 (5. Be2 0-0 6. Nf3 Nbd7 7. 0-0 e5 8. Be3 Qe7 9. Qc2 c6 10. Rad1 h6 11. Rfe1 Ng4 12. Bc1 exd4 13. Nxd4 Nxf2 14. Kxf2 Qh4+ 15. g3 Qxh2+ 16. Ke3 h5)',
                '1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. Nf3 0-0 6. Be2 Nbd7 7. 0-0 e5 8. Be3 Qe7 9. Qc2 c6 10. Rad1 h6 11. Rfe1 Ng4 12. Bc1 exd4 13. Nxd4 Nxf2 14. Kxf2 Qh4+ 15. Kf1 Bxd4 16. Rxd4 Qf6+ 17. Bf3 Qxd4 (5. Be2 0-0 6. Nf3 Nbd7 7. 0-0 e5 8. Be3 Qe7 9. Qc2 c6 10. Rad1 h6 11. Rfe1 Ng4 12. Bc1 exd4 13. Nxd4 Nxf2 14. Kxf2 Qh4+ 15. Kf1 Bxd4 16. Rxd4 Qf6+ 17. Bf3 Qxd4)',
                '1. d4 Nf6 2. c4 g6 3. Nc3 Bg7 4. e4 d6 5. Nf3 0-0 6. Be2 Nbd7 7. Be3 e5 8. d5 Ng4 9. Bg5 f6 10. Bd2 f5 11. h3 Nxf2 12. Kxf2 fxe4 13. Nxe4 Qh4+ 14. Ke3 Bh6+ 15. Kd3 Qxe4+ 16. Kxe4 Nc5# (5. Be2 0-0 6. Nf3 Nbd7 7. Be3 e5 8. d5 Ng4 9. Bg5 f6 10. Bd2 f5 11. h3 Nxf2 12. Kxf2 fxe4 13. Nxe4 Qh4+ 14. Ke3 Bh6+ 15. Kd3 Qxe4+ 16. Kxe4 Nc5#)',
                '1. e4 e5 2. Nf3 Nc6 3. Bb5 a6 4. Ba4 Nf6 5. Nc3 b5 6. Bb3 Be7 7. a4 b4 8. Nd5 0-0 9. Nxf6+ Bxf6',
                '1. e4 e6 2. d4 d5 3. Nc3 Nf6 4. e5 Nfd7 5. f4 c5 6. Nf3 Nc6 7. Be3 cxd4 8. Nxd4 Bc5 9. Qd2 Bxd4 10. Bxd4 Nxd4 11. Qxd4 Qb6 12. Qd2 Qxb2 13. Rb1 Qa3 14. Nb5 Qxa2 15. Nd6+ Ke7 16. Rc1',
                '1. e4 c6 2. d4 d5 3. Nc3 dxe4 4. Nxe4 Bf5 5. Ng3 Bg6 6. h4 h6 7. Nf3 Nd7',
                '1. e4 c6 2. d4 d5 3. e5 c5 4. dxc5 e6 5. a3 Bxc5 6. b4 Be7 7. Nf3 f6 8. Bb2 a5 9. b5 Nd7 10. Bd3 Nh6 11. Nbd2 Nf7 12. exf6 Bxf6 13. Bxf6 Qxf6 14. c4 Nc5 15. Bc2 a4 (5. Be3 Nd7 6. Bb5 Ne7 7. c3 a6 8. Bxd7+ Bxd7 9. Nf3 Nf5 10. Bd4 Nxd4 11. cxd4 b6 12. cxb6 Qxb6)',
                '1. e4 c6 2. d4 d5 3. e5 c5 4. c3 Nc6 5. Nf3 cxd4 6. cxd4 Bg4 7. Be2 e6 8. 0-0 Nge7 9. Nc3 Nf5',
                '1. e4 e5 2. Nf3 Nc6 3. Bc4 Bc5 4. c3 Nf6 5. d4 exd4 6. cxd4 Bb4+ 7. Bd2 Nxe4 8. Bxb4 Nxb4 9. Bxf7+ Kxf7 10. Qb3+ d5 11. Ne5+ Ke6 12. Qxb4 Qf8 13. Qxf8 Rxf8 14. f3 Nd6',
                '1. e4 d6 2. d4 Nf6 3. Nc3 g6 4.f4 Bg7 (4. Nf3 Bg7 5. Bc4 0-0)',
                '1. h4 Nc6 2. Rh3 d5 3. Rg3 Nf6 4. a4 Ne4 5. Rga3 e5 6. R3a2 Qxh4',
                '1. e3 f6 2. d4 g5',
                '1. Nf3 Nf6 2. Nc3 Nc6 3. Ne4 Ne5 4. Nc3 Nc6 5. Ne4 Ne5 6. Nc3',
                '1. h3 a6 2. h4 a5 3. h5 b6 4. h6 Bb7 5. hxg7 Ra7',
                '1. g4 a6 2. g5 f5',
                '1. b4 a5 2. a3 axb4 3. Ra2 bxa3 4. Rb2 a2 5. Nc3 e6 6. Rb3 d6'
                ]
    # Build tasks for multiprocessing if no opening book move
    tasks = []
    result_scores = {}

    normalized_opening = normalize_pgn(opening_moves)
    if normalized_opening == '1. e4':
        best_options = [(1, 4, 3, 4, 'P'), (1, 2, 3, 2, 'P'), (1, 3, 3, 3, 'P'), (1, 4, 2, 4, 'P'), (1, 2, 2, 2, 'P')]
        # e5, c5, d5, e6, c6
        best_option = random.choice(best_options)
        previous_score = score(board, 'b')
        result_scores[best_option] = previous_score
    elif opening_moves != 'none':
        played_list = extract_moves(opening_moves)
        for opening in openings:
            next_move = opening_book_next_move(opening, played_list)
            if next_move is None:
                continue
            print("NM:", next_move)
            if next_move in {'0-0', 'O-O'}:
                if can_castle(board, 'w', 'kingside'):
                    previous_score = score(board, 'b')
                    result_scores[('0-0')] = previous_score
                    break  # Use first valid opening match
            elif next_move in {'0-0-0', 'O-O-O'}:
                if can_castle(board, 'w', 'queenside'):
                    previous_score = score(board, 'b')
                    result_scores[('0-0-0')] = previous_score
                    break  # Use first valid opening match
            elif len(clean_move(next_move)) == 5:
                try:
                    piece, from_row, from_col, to_row, to_col = extract_long_algebraic(next_move)
                    pos = str(from_col) + str(from_row)
                    row, col = pos_to_indices(pos)
                    pos = str(to_col) + str(to_row)
                    target_row, target_col = pos_to_indices(pos)
                    # Validate the move is legal: piece exists at source, destination is valid
                    if 0 <= row < 8 and 0 <= col < 8 and 0 <= target_row < 8 and 0 <= target_col < 8:
                        if board[row][col] == piece.upper():
                            previous_score = score(board, 'b')
                            kp = _opening_book_key_piece(board, row, col, target_row, target_col, next_move)
                            result_scores[(row, col, target_row, target_col, kp)] = previous_score
                            break  # Use first valid opening match
                except (ValueError, IndexError):
                    pass  # Invalid move format, skip
            elif is_pawn_capture(next_move) and len(next_move) >= 4:
                try:
                    col, row = next_move[2], next_move[3]
                    from_col = pos_to_indices_col(next_move[0])
                    pos = str(col) + str(row)
                    to_row, to_col = pos_to_indices(pos)
                    # Validate the move is legal: pawn exists at source
                    if 0 <= to_row < 8 and 0 <= to_col < 8 and 0 <= from_col < 8:
                        if to_row > 0 and board[to_row-1][from_col] == 'P':
                            previous_score = score(board, 'b')
                            cap_piece = _opening_book_key_piece(board, to_row-1, from_col, to_row, to_col, next_move)
                            result_scores[(to_row-1, from_col, to_row, to_col, cap_piece)] = previous_score
                            break  # Use first valid opening match
                except (ValueError, IndexError):
                    pass  # Invalid move format, skip
            else:
                try:
                    next_move_clean = clean_move(next_move)
                    piece, to_col, to_row, disambig = parse_move(next_move_clean)
                    if piece and to_col and to_row and not disambig:
                        pos = str(to_col) + str(to_row)
                        row, col = pos_to_indices(pos)
                        from_row, from_col = convert_move(board, row, col, piece.lower(), 'w')
                        # Validate the move is legal: piece exists at source
                        if from_row is not None and from_col is not None:
                            if 0 <= from_row < 8 and 0 <= from_col < 8:
                                if board[from_row][from_col] == piece.upper():
                                    previous_score = score(board, 'b')
                                    kp = _opening_book_key_piece(board, from_row, from_col, row, col, next_move)
                                    result_scores[(from_row, from_col, row, col, kp)] = previous_score
                                    break  # Use first valid opening match
                    if piece and to_col and to_row and disambig:
                        pos = str(to_col) + str(to_row)
                        row, col = pos_to_indices(pos)
                        from_row = from_col = None

                        # Find source square constrained by SAN disambiguation.
                        for r in range(8):
                            for c in range(8):
                                if board[r][c] != piece.upper():
                                    continue
                                if disambig in "abcdefgh" and indices_to_pos_col(c) != disambig:
                                    continue
                                if disambig in "12345678" and str(r + 1) != disambig:
                                    continue

                                dr = row - r
                                dc = col - c
                                ok = False

                                if piece.lower() == 'n':
                                    ok = (abs(dr), abs(dc)) in {(2, 1), (1, 2)}
                                elif piece.lower() == 'k':
                                    ok = max(abs(dr), abs(dc)) == 1
                                elif piece.lower() in {'r', 'b', 'q'}:
                                    if piece.lower() == 'r':
                                        ok = (dr == 0 or dc == 0)
                                    elif piece.lower() == 'b':
                                        ok = abs(dr) == abs(dc)
                                    else:
                                        ok = (dr == 0 or dc == 0 or abs(dr) == abs(dc))
                                    if ok:
                                        step_r = 0 if dr == 0 else (1 if dr > 0 else -1)
                                        step_c = 0 if dc == 0 else (1 if dc > 0 else -1)
                                        rr, cc = r + step_r, c + step_c
                                        while (rr, cc) != (row, col):
                                            if board[rr][cc] != '0':
                                                ok = False
                                                break
                                            rr += step_r
                                            cc += step_c

                                if ok:
                                    from_row, from_col = r, c
                                    break
                            if from_row is not None:
                                break

                        if from_row is not None and from_col is not None:
                            if board[from_row][from_col] == piece.upper():
                                previous_score = score(board, 'b')
                                kp = _opening_book_key_piece(board, from_row, from_col, row, col, next_move)
                                result_scores[(from_row, from_col, row, col, kp)] = previous_score
                                break  # Use first valid opening match
                except (ValueError, IndexError, TypeError):
                    pass  # Invalid move format, skip

    if not result_scores:
        # Quickly collect all legal move tasks for parallel evaluation
        for row in range(8):
            for col in range(8):
                piece = board[row][col]

                # White Pawns
                if piece == 'P':
                    # Two-square advance
                    if row == 1 and board[row+2][col] == '0' and board[row+1][col] == '0':
                            new_board = [r[:] for r in board]
                            key_args = (new_board, row, col, row+2, col, good_moves, 'P', white_king_row, white_king_col, '0', position_history)
                            tasks.append(key_args)
                    # One-square advance
                    if row < 7 and board[row+1][col] == '0':
                            promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                            for promoted_piece in promotion_choices:
                                new_board = [r[:] for r in board]
                                key_args = (new_board, row, col, row+1, col, good_moves, promoted_piece, white_king_row, white_king_col, '0', position_history)
                                tasks.append(key_args)
                    # Captures
                    if row < 7 and col > 0 and board[row+1][col-1] in BLACK_PIECES:
                            captured_piece = board[row+1][col-1]
                            promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                            for promoted_piece in promotion_choices:
                                new_board = [r[:] for r in board]
                                key_args = (new_board, row, col, row+1, col-1, good_moves, promoted_piece, white_king_row, white_king_col, captured_piece, position_history)
                                tasks.append(key_args)
                    if row < 7 and col < 7 and board[row+1][col+1] in BLACK_PIECES:
                            captured_piece = board[row+1][col+1]
                            promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                            for promoted_piece in promotion_choices:
                                new_board = [r[:] for r in board]
                                key_args = (new_board, row, col, row+1, col+1, good_moves, promoted_piece, white_king_row, white_king_col, captured_piece, position_history)
                                tasks.append(key_args)

                # White Knights
                elif piece == 'N':
                    knight_moves = [
                        (row+2, col+1), (row+2, col-1), (row-2, col+1), (row-2, col-1),
                        (row+1, col+2), (row+1, col-2), (row-1, col+2), (row-1, col-2)
                    ]
                    for new_row, new_col in knight_moves:
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            target = board[new_row][new_col]
                            if target == '0' or target in BLACK_PIECES:
                                new_board = [r[:] for r in board]
                                key_args = (new_board, row, col, new_row, new_col, good_moves, 'N', white_king_row, white_king_col, target, position_history)
                                tasks.append(key_args)

                # White Bishops
                elif piece == 'B':
                    for dr, dc in BISHOP_DELTAS:
                        for dist in range(1, 8):
                            new_row, new_col = row + dr*dist, col + dc*dist
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                target = board[new_row][new_col]
                                if target == '0':
                                    new_board = [r[:] for r in board]
                                    key_args = (new_board, row, col, new_row, new_col, good_moves, 'B', white_king_row, white_king_col, '0', position_history)
                                    tasks.append(key_args)
                                elif target in BLACK_PIECES:
                                    new_board = [r[:] for r in board]
                                    key_args = (new_board, row, col, new_row, new_col, good_moves, 'B', white_king_row, white_king_col, target, position_history)
                                    tasks.append(key_args)
                                    break
                                else:
                                    break
                            else:
                                break

                # White Rooks
                elif piece == 'R':
                    for dr, dc in ROOK_DELTAS:
                        for dist in range(1, 8):
                            new_row, new_col = row + dr*dist, col + dc*dist
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                target = board[new_row][new_col]
                                if target == '0':
                                    new_board = [r[:] for r in board]
                                    key_args = (new_board, row, col, new_row, new_col, good_moves, 'R', white_king_row, white_king_col, '0', position_history)
                                    tasks.append(key_args)
                                elif target in BLACK_PIECES:
                                    new_board = [r[:] for r in board]
                                    key_args = (new_board, row, col, new_row, new_col, good_moves, 'R', white_king_row, white_king_col, target, position_history)
                                    tasks.append(key_args)
                                    break
                                else:
                                    break
                            else:
                                break

                # White Queen
                elif piece == 'Q':
                    for dr, dc in QUEEN_DELTAS:
                        for dist in range(1, 8):
                            new_row, new_col = row + dr*dist, col + dc*dist
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                target = board[new_row][new_col]
                                if target == '0':
                                    new_board = [r[:] for r in board]
                                    key_args = (new_board, row, col, new_row, new_col, good_moves, 'Q', white_king_row, white_king_col, '0', position_history)
                                    tasks.append(key_args)
                                elif target in BLACK_PIECES:
                                    new_board = [r[:] for r in board]
                                    key_args = (new_board, row, col, new_row, new_col, good_moves, 'Q', white_king_row, white_king_col, target, position_history)
                                    tasks.append(key_args)
                                    break
                                else:
                                    break
                            else:
                                break

                # White King
                elif piece == 'K':
                    king_moves = [
                        (row+1, col), (row-1, col), (row, col+1), (row, col-1),
                        (row+1, col+1), (row+1, col-1), (row-1, col+1), (row-1, col-1)
                    ]
                    for new_row, new_col in king_moves:
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            target = board[new_row][new_col]
                            if target == '0' or target in BLACK_PIECES:
                                new_board = [r[:] for r in board]
                                key_args = (new_board, row, col, new_row, new_col, good_moves, 'K', white_king_row, white_king_col, target, position_history)
                                tasks.append(key_args)

        # Add castling moves if applicable (must not be in or pass through check)
        if can_castle(board, 'w', 'kingside'):
            new_board = [r[:] for r in board]
            key_args = (new_board, None, None, None, None, good_moves, '0-0', white_king_row, white_king_col, None, position_history)
            tasks.append(key_args)
        if can_castle(board, 'w', 'queenside'):
            new_board = [r[:] for r in board]
            key_args = (new_board, None, None, None, None, good_moves, '0-0-0', white_king_row, white_king_col, None, position_history)
            tasks.append(key_args)

        # Multiprocessing inside a web request is usually a net loss on shared hosting
        # (process spawn + pickling). Default to sequential.
        if not ENABLE_MULTIPROCESSING:
            results = [evaluate_chunks_black(tasks)]
        else:
            # Optimize multiprocessing - only use if tasks are numerous enough to justify overhead
            cpu_count = os.cpu_count() or 4

            # For small task lists, process sequentially (multiprocessing overhead not worth it)
            if len(tasks) < max(2, cpu_count // 2):
                results = [evaluate_chunks_black(tasks)]
            else:
                # Efficient chunking: divide tasks evenly across processes
                chunk_size = max(1, len(tasks) // cpu_count)
                chunks = [tasks[i*chunk_size:(i+1)*chunk_size] for i in range(cpu_count)]
                # Handle remainder
                if len(tasks) % cpu_count:
                    chunks[-1].extend(tasks[cpu_count*chunk_size:])

                # Use context manager for automatic cleanup
                with Pool(processes=cpu_count) as pool:
                    results = pool.map(evaluate_chunks_black, chunks)

        result_scores = {}
        # Optimized: process results more efficiently
        for chunk_result in results:
            if chunk_result:
                for key, scoring in chunk_result:
                    if key:
                        result_scores[key] = scoring
    if result_scores:
        best_move = _pick_best_move_from_scores(result_scores, pick_lowest_score=True)
        previous_score = min(result_scores.values())
        if best_move != '0-0' and best_move != '0-0-0':
            best_row, best_col, target_row, target_col, best_piece = best_move
    if not result_scores:
        for row in rows:
            for col in cols:
                piece = board[row][col]
                if piece == 'P':
                    directions = [1, 2, 3, 4]
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        if direction == 1 and row == 1 and board[row+2][col] == '0' and board[row+1][col] == '0':
                            good_right = False
                            good_left = False
                            if col > 0:
                                if board[row+2][col-1] != 'p':
                                    good_left = True
                            else:
                                good_left = True
                            if col < 7:
                                if board[row+2][col+1] != 'p':
                                    good_right = True
                            else:
                                good_right = True
                            if good_right and good_left:
                                print(indices_to_pos(row+2, col))
                                board[row][col] = '0'
                                board[row+2][col] = 'P'
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                    if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                        black_king_row, black_king_col = find_king(board, 'w')
                                        if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                            checkmate = True
                                        else:
                                            stalemate = True
                                    elif best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                        bad_checkmate = True
                                    if not checkmate and not bad_checkmate and not stalemate:
                                        if best_piece != 'p':
                                          if board[target_row][target_col] in WHITE_PIECES:
                                            print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                          else:
                                            print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                        else:
                                            if board[target_row][target_col] in WHITE_PIECES:
                                              print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                            else:
                                              print(indices_to_pos(target_row, target_col))
                                        _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                        best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                        if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                            checkmate2 = True
                                        if not checkmate2:
                                            if best_piece2 != 'P':
                                                if board[target_row2][target_col2] in BLACK_PIECES:
                                                  print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                                else:
                                                  print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                            else:
                                                if board[target_row2][target_col2] in BLACK_PIECES:
                                                  print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                                else:
                                                  print(indices_to_pos(target_row2, target_col2))
                                            _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                            current_score = score(board, 'b')
                                            for move in good_moves:
                                                if (row, col, row+2, col, 'P', '0') == move:
                                                    current_score -= 0.5
                                            print(current_score)
                                            print()
                                            _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                            if current_score < previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, row+2, col, 'P')]
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, row+2, col, 'P'))
                                    elif checkmate:
                                        print_board(board)
                                        print('CHECKMATE! you lose')
                                        output = print_moves('w', number_of_moves, game_moves)
                                        print(output.rstrip(' '), end='')
                                        next_move = print_piece_move(board, piece, row, col, row+2, col, '0', 'w')
                                        print(' ' + next_move + '#')
                                        return next_move
                                        #sys.exit()
                                    elif bad_checkmate:
                                        current_score = 1000
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, row+2, col, 'P')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, row+2, col, 'P'))
                                board[row][col] = 'P'
                                board[row+2][col] = '0'
                                checkmate = False
                                checkmate2 = False
                                bad_checkmate = False
                                stalemate = False

                        elif direction == 2 and row < 7 and board[row+1][col] == '0':
                            print(indices_to_pos(row+1, col))
                            promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                            for promoted_piece in promotion_choices:
                                board[row][col] = '0'
                                board[row+1][col] = promoted_piece
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                    if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                        black_king_row, black_king_col = find_king(board, 'b')
                                        if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                            checkmate = True
                                        else:
                                            stalemate = True
                                    if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                      bad_checkmate = True
                                    if not checkmate and not bad_checkmate and not stalemate:
                                        if best_piece != 'p':
                                          if board[target_row][target_col] in WHITE_PIECES:
                                            print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                          else:
                                            print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                        else:
                                            if board[target_row][target_col] in WHITE_PIECES:
                                              print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                            else:
                                              print(indices_to_pos(target_row, target_col))
                                        _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                        best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                        if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                            checkmate2 = True
                                        if not checkmate2:
                                            if best_piece2 != 'P':
                                                if board[target_row2][target_col2] in BLACK_PIECES:
                                                  print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                                else:
                                                  print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                            else:
                                                if board[target_row2][target_col2] in BLACK_PIECES:
                                                  print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                                else:
                                                  print(indices_to_pos(target_row2, target_col2))
                                            _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                            current_score = score(board, 'b')
                                            for move in good_moves:
                                                if (row, col, row+1, col, promoted_piece, '0') == move:
                                                    current_score -= 0.5
                                            print(current_score)
                                            print()
                                            _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                            if current_score < previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, row+1, col, promoted_piece)]
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, row+1, col, promoted_piece))
                                    elif checkmate:
                                        print_board(board)
                                        print('CHECKMATE! you lose')
                                        output = print_moves('w', number_of_moves, game_moves)
                                        print(output.rstrip(' '), end='')
                                        next_move = print_piece_move(board, promoted_piece, row, col, row+1, col, '0', 'w')
                                        print(' ' + next_move + '#')
                                        return next_move
                                        #sys.exit()
                                    elif bad_checkmate:
                                        current_score = 1000
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, row+1, col, promoted_piece)]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, row+1, col, promoted_piece))
                                board[row][col] = 'P'
                                board[row+1][col] = '0'
                                checkmate = False
                                checkmate2 = False
                                bad_checkmate = False
                                stalemate = False

                        elif direction == 3 and row < 7 and col > 0 and board[row+1][col-1] in BLACK_PIECES:
                            captured_piece = board[row+1][col-1]
                            promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                            for promoted_piece in promotion_choices:
                                board[row][col] = '0'
                                board[row+1][col-1] = promoted_piece
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                    if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                        black_king_row, black_king_col = find_king(board, 'b')
                                        if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                            checkmate = True
                                        else:
                                            stalemate = True
                                    if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                        bad_checkmate = True
                                    if not checkmate and not bad_checkmate and not stalemate:
                                        if best_piece != 'p':
                                          if board[target_row][target_col] in WHITE_PIECES:
                                            print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                          else:
                                            print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                        else:
                                            if board[target_row][target_col] in WHITE_PIECES:
                                              print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                            else:
                                              print(indices_to_pos(target_row, target_col))
                                        _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                        best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                        if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                            checkmate2 = True
                                        if not checkmate2:
                                            if best_piece2 != 'P':
                                                if board[target_row2][target_col2] in BLACK_PIECES:
                                                  print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                                else:
                                                  print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                            else:
                                                if board[target_row2][target_col2] in BLACK_PIECES:
                                                  print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                                else:
                                                  print(indices_to_pos(target_row2, target_col2))
                                            _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                            current_score = score(board, 'b')
                                            for move in good_moves:
                                                if (row, col, row+1, col-1, promoted_piece, captured_piece) == move:
                                                    current_score -= 0.5
                                            print(current_score)
                                            print()
                                            _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                            if current_score < previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, row+1, col-1, promoted_piece)]
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, row+1, col-1, promoted_piece))
                                    elif checkmate:
                                        print_board(board)
                                        print('CHECKMATE! you lose')
                                        output = print_moves('w', number_of_moves, game_moves)
                                        print(output.rstrip(' '), end='')
                                        next_move = print_piece_move(board, promoted_piece, row, col, row+1, col-1, captured_piece, 'w')
                                        print(' ' + next_move + '#')
                                        return next_move
                                        #sys.exit()
                                    elif bad_checkmate:
                                        current_score = 1000
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, row+1, col-1, promoted_piece)]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, row+1, col-1, promoted_piece))
                                board[row][col] = 'P'
                                board[row+1][col-1] = captured_piece
                                checkmate = False
                                checkmate2 = False
                                bad_checkmate = False
                                stalemate = False

                        elif direction == 3 and row == 4 and col > 0 and board[row][col-1] == 'p' and en_passant == col-1:
                            print('en_passant')
                            board[row][col-1] = '0'
                            board[row][col] = '0'
                            board[row+1][col-1] = 'P'
                            if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                    black_king_row, black_king_col = find_king(board, 'b')
                                    if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                        checkmate = True
                                    else:
                                        stalemate = True
                                if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                    bad_checkmate = True
                                if not checkmate and not bad_checkmate and not stalemate:
                                    if best_piece != 'p':
                                      if board[target_row][target_col] in WHITE_PIECES:
                                        print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                      else:
                                        print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                    else:
                                        if board[target_row][target_col] in WHITE_PIECES:
                                          print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                        else:
                                          print(indices_to_pos(target_row, target_col))
                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                    best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                    if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                        checkmate2 = True
                                    if not checkmate2:
                                        if best_piece2 != 'P':
                                            if board[target_row2][target_col2] in BLACK_PIECES:
                                              print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                            else:
                                              print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                        else:
                                            if board[target_row2][target_col2] in BLACK_PIECES:
                                              print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                            else:
                                              print(indices_to_pos(target_row2, target_col2))
                                        _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                        current_score = score(board, 'b')
                                        for move in good_moves:
                                            if (row, col, row+1, col-1, 'p', 'P') == move:
                                                current_score += 0.5
                                        print(current_score)
                                        print()
                                        _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                        _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, row+1, col-1, 'en_passant_minus')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, row+1, col-1, 'en_passant_minus'))
                                elif checkmate:
                                    print_board(board)
                                    print('CHECKMATE! you lose')
                                    output = print_moves('w', number_of_moves, game_moves)
                                    print(output.rstrip(' '), end='')
                                    next_move = print_piece_move(board, piece, row, col, row+1, col-1, 'p', 'w')
                                    print(' ' + next_move + '#')
                                    return next_move
                                    #sys.exit()
                                elif bad_checkmate:
                                    current_score = 1000
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, row+1, col-1, 'p')]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, row+1, col-1, 'p'))
                            board[row][col] = 'P'
                            board[row][col-1] = 'p'
                            board[row+1][col-1] = '0'
                            checkmate = False
                            checkmate2 = False
                            bad_checkmate = False
                            stalemate = False

                        elif direction == 4 and row < 7 and col < 7 and board[row+1][col+1] in BLACK_PIECES:
                            captured_piece = board[row+1][col+1]
                            promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                            for promoted_piece in promotion_choices:
                                board[row][col] = '0'
                                board[row+1][col+1] = promoted_piece
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                    if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                        black_king_row, black_king_col = find_king(board, 'b')
                                        if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                            checkmate = True
                                        else:
                                            stalemate = True
                                    if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                        bad_checkmate = True
                                    if not checkmate and not bad_checkmate and not stalemate:
                                        if best_piece != 'p':
                                          if board[target_row][target_col] in WHITE_PIECES:
                                            print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                          else:
                                            print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                        else:
                                            if board[target_row][target_col] in WHITE_PIECES:
                                              print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                            else:
                                              print(indices_to_pos(target_row, target_col))
                                        _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                        best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                        if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                            checkmate2 = True
                                        if not checkmate2:
                                            if best_piece2 != 'P':
                                                if board[target_row2][target_col2] in BLACK_PIECES:
                                                  print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                                else:
                                                  print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                            else:
                                                if board[target_row2][target_col2] in BLACK_PIECES:
                                                  print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                                else:
                                                  print(indices_to_pos(target_row2, target_col2))
                                            _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                            current_score = score(board, 'b')
                                            for move in good_moves:
                                                if (row, col, row+1, col+1, promoted_piece, captured_piece) == move:
                                                    current_score -= 0.5
                                            print(current_score)
                                            print()
                                            _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                            if current_score < previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, row+1, col+1, promoted_piece)]
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, row+1, col+1, promoted_piece))
                                    elif checkmate:
                                        print_board(board)
                                        print('CHECKMATE! you lose')
                                        output = print_moves('w', number_of_moves, game_moves)
                                        print(output.rstrip(' '), end='')
                                        next_move = print_piece_move(board, promoted_piece, row, col, row+1, col+1, captured_piece, 'w')
                                        print(' ' + next_move + '#')
                                        return next_move
                                        #sys.exit()
                                    elif bad_checkmate:
                                        current_score = 1000
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, row+1, col+1, promoted_piece)]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, row+1, col+1, promoted_piece))
                                board[row][col] = 'P'
                                board[row+1][col+1] = captured_piece
                                checkmate = False
                                checkmate2 = False
                                bad_checkmate = False
                                stalemate = False

                        elif direction == 4 and row == 4 and col < 7 and board[row][col+1] == 'p' and en_passant == col+1:
                            print('en_passant')
                            board[row][col+1] = '0'
                            board[row][col] = '0'
                            board[row+1][col+1] = 'P'
                            if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                    black_king_row, black_king_col = find_king(board, 'b')
                                    if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                        checkmate = True
                                    else:
                                        stalemate = True
                                if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                    bad_checkmate = True
                                if not checkmate and not bad_checkmate and not stalemate:
                                    if best_piece != 'p':
                                      if board[target_row][target_col] in WHITE_PIECES:
                                        print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                      else:
                                        print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                    else:
                                        if board[target_row][target_col] in WHITE_PIECES:
                                          print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                        else:
                                          print(indices_to_pos(target_row, target_col))
                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                    best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                    if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                        checkmate2 = True
                                    if not checkmate2:
                                        if best_piece2 != 'P':
                                            if board[target_row2][target_col2] in BLACK_PIECES:
                                              print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                            else:
                                              print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                        else:
                                            if board[target_row2][target_col2] in BLACK_PIECES:
                                              print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                            else:
                                              print(indices_to_pos(target_row2, target_col2))
                                        _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                        current_score = score(board, 'b')
                                        for move in good_moves:
                                            if (row, col, row+1, col+1, 'p', 'P') == move:
                                                current_score += 0.5
                                        print(current_score)
                                        print()
                                        _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                        _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, row+1, col+1, 'en_passant_plus')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, row+1, col+1, 'en_passant_plus'))
                                elif checkmate:
                                    print_board(board)
                                    print('CHECKMATE! you lose')
                                    output = print_moves('w', number_of_moves, game_moves)
                                    print(output.rstrip(' '), end='')
                                    next_move = print_piece_move(board, piece, row, col, row+1, col+1, 'p', 'w')
                                    print(' ' + next_move + '#')
                                    return next_move
                                    #sys.exit()
                                elif bad_checkmate:
                                    current_score = 1000
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, row+1, col+1, 'p')]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, row+1, col+1, 'p'))
                            board[row][col] = 'P'
                            board[row][col+1] = 'p'
                            board[row+1][col+1] = '0'
                            checkmate = False
                            checkmate2 = False
                            bad_checkmate = False
                            stalemate = False


                elif piece == 'N':
                    directions = KNIGHT_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        new_row = row + direction[0]
                        new_col = col + direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                captured_piece = board[new_row][new_col]
                                if board[new_row][new_col] in BLACK_PIECES:
                                  print('N' + 'x' + indices_to_pos(new_row, new_col))
                                else:
                                  print('N' + indices_to_pos(new_row, new_col))
                                board[row][col] = '0'
                                board[new_row][new_col] = 'N'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = 0.25
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, 'N')]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, 'N'))
                                else:
                                    if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                        if draw:
                                            current_score = 0.25
                                            if current_score < previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, new_row, new_col, piece)]
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, new_row, new_col, piece))
                                        else:
                                            if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                black_king_row, black_king_col = find_king(board, 'b')
                                                if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                                    checkmate = True
                                                else:
                                                    stalemate = True
                                            if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                                bad_checkmate = True
                                            if not checkmate and not bad_checkmate and not stalemate:
                                                if best_piece != 'p':
                                                  if board[target_row][target_col] in WHITE_PIECES:
                                                    print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                                  else:
                                                    print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                                else:
                                                  if board[target_row][target_col] in WHITE_PIECES:
                                                    print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                                  else:
                                                    print(indices_to_pos(target_row, target_col))
                                                _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                                best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                                if draw2:
                                                    current_score = 0.25
                                                    if current_score < previous_score:
                                                        previous_score = current_score
                                                        best_moves = [(row, col, new_row, new_col, piece)]
                                                    elif current_score == previous_score:
                                                        best_moves.append((row, col, new_row, new_col, piece))
                                                else:
                                                    if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                                        checkmate2 = True
                                                    if not checkmate2:
                                                        if best_piece2 != 'P':
                                                            if board[target_row2][target_col2] in BLACK_PIECES:
                                                              print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                                            else:
                                                              print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                                        else:
                                                            if board[target_row2][target_col2] in BLACK_PIECES:
                                                              print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                                            else:
                                                              print(indices_to_pos(target_row2, target_col2))
                                                        _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                                        current_score = score(board, 'b')
                                                        for move in good_moves:
                                                            if (row, col, new_row, new_col, 'N', captured_piece) == move:
                                                                current_score -= 0.5
                                                        print(current_score)
                                                        print()
                                                        _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                                        _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                        if current_score < previous_score:
                                                            previous_score = current_score
                                                            best_moves = [(row, col, new_row, new_col, 'N')]
                                                        elif current_score == previous_score:
                                                            best_moves.append((row, col, new_row, new_col, 'N'))
                                            elif checkmate:
                                                print_board(board)
                                                print('CHECKMATE! you lose')
                                                output = print_moves('w', number_of_moves, game_moves)
                                                print(output.rstrip(' '), end='')
                                                next_move = print_piece_move(board, piece, row, col, new_row, new_col, captured_piece, 'w')
                                                print(' ' + next_move + '#')
                                                return next_move
                                                #sys.exit()
                                            elif bad_checkmate:
                                                current_score = 1000
                                                if current_score < previous_score:
                                                    previous_score = current_score
                                                    best_moves = [(row, col, new_row, new_col, 'N')]
                                                elif current_score == previous_score:
                                                    best_moves.append((row, col, new_row, new_col, 'N'))
                                board[row][col] = 'N'
                                board[new_row][new_col] = captured_piece
                                checkmate = False
                                checkmate2 = False
                                bad_checkmate = False
                                stalemate = False
                                position_history[pos_hash] -= 1

                elif piece == 'B':
                    directions = BISHOP_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                    captured_piece = board[new_row][new_col]
                                    if board[new_row][new_col] in BLACK_PIECES:
                                      print('B' + 'x' + indices_to_pos(new_row, new_col))
                                    else:
                                      print('B' + indices_to_pos(new_row, new_col))
                                    board[row][col] = '0'
                                    board[new_row][new_col] = 'B'
                                    # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                    pos_hash = board_to_hash(board)
                                    position_history[pos_hash] += 1
                                    if position_history[pos_hash] >= 3:
                                        current_score = 0.25
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, 'B')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, 'B'))
                                    else:
                                        if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                            best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                            if draw:
                                                current_score = 0.25
                                                if current_score < previous_score:
                                                    previous_score = current_score
                                                    best_moves = [(row, col, new_row, new_col, piece)]
                                                elif current_score == previous_score:
                                                    best_moves.append((row, col, new_row, new_col, piece))
                                            else:
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                    black_king_row, black_king_col = find_king(board, 'b')
                                                    if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                                        checkmate = True
                                                    else:
                                                        stalemate = True
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                                    bad_checkmate = True
                                                if not checkmate and not bad_checkmate and not stalemate:
                                                    if best_piece != 'p':
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                                      else:
                                                        print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                                    else:
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                                      else:
                                                        print(indices_to_pos(target_row, target_col))
                                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                                    best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                                    if draw2:
                                                        current_score = 0.25
                                                        if current_score < previous_score:
                                                            previous_score = current_score
                                                            best_moves = [(row, col, new_row, new_col, piece)]
                                                        elif current_score == previous_score:
                                                            best_moves.append((row, col, new_row, new_col, piece))
                                                    else:
                                                        if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                                            checkmate2 = True
                                                        if not checkmate2:
                                                            if best_piece2 != 'P':
                                                              if board[target_row2][target_col2] in BLACK_PIECES:
                                                                print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                                              else:
                                                                print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                                            else:
                                                              if board[target_row2][target_col2] in BLACK_PIECES:
                                                                print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                                              else:
                                                                print(indices_to_pos(target_row2, target_col2))
                                                            _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                                            current_score = score(board, 'b')
                                                            for move in good_moves:
                                                                if (row, col, new_row, new_col, 'B', captured_piece) == move:
                                                                    current_score -= 0.5
                                                            print(current_score)
                                                            print()
                                                            _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                            if current_score < previous_score:
                                                                previous_score = current_score
                                                                best_moves = [(row, col, new_row, new_col, 'B')]
                                                            elif current_score == previous_score:
                                                                best_moves.append((row, col, new_row, new_col, 'B'))
                                                elif checkmate:
                                                    print_board(board)
                                                    print('CHECKMATE! you lose')
                                                    output = print_moves('w', number_of_moves, game_moves)
                                                    print(output.rstrip(' '), end='')
                                                    next_move = print_piece_move(board, piece, row, col, new_row, new_col, captured_piece, 'w')
                                                    print(' ' + next_move + '#')
                                                    return next_move
                                                    #sys.exit()
                                                elif bad_checkmate:
                                                    current_score = 1000
                                                    if current_score < previous_score:
                                                        previous_score = current_score
                                                        best_moves = [(row, col, new_row, new_col, 'B')]
                                                    elif current_score == previous_score:
                                                        best_moves.append((row, col, new_row, new_col, 'B'))
                                    board[row][col] = 'B'
                                    board[new_row][new_col] = captured_piece
                                    checkmate = False
                                    checkmate2 = False
                                    bad_checkmate = False
                                    stalemate = False
                                    position_history[pos_hash] -= 1

                                else:
                                    break
                                if board[new_row][new_col] in BLACK_PIECES:
                                    break
                            else:
                                break

                elif piece == 'R':
                    directions = ROOK_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                    captured_piece = board[new_row][new_col]
                                    if board[new_row][new_col] in BLACK_PIECES:
                                      print('R' + 'x' + indices_to_pos(new_row, new_col))
                                    else:
                                      print('R' + indices_to_pos(new_row, new_col))
                                    board[row][col] = '0'
                                    board[new_row][new_col] = 'R'
                                    # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                    pos_hash = board_to_hash(board)
                                    position_history[pos_hash] += 1
                                    if position_history[pos_hash] >= 3:
                                        current_score = 0.25
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, 'R')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, 'R'))
                                    else:
                                        if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                            best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                            if draw:
                                                current_score = 0.25
                                                if current_score < previous_score:
                                                    previous_score = current_score
                                                    best_moves = [(row, col, new_row, new_col, piece)]
                                                elif current_score == previous_score:
                                                    best_moves.append((row, col, new_row, new_col, piece))
                                            else:
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                    black_king_row, black_king_col = find_king(board, 'b')
                                                    if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                                        checkmate = True
                                                    else:
                                                        stalemate = True
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                                    bad_checkmate = True
                                                if not checkmate and not bad_checkmate and not stalemate:
                                                    if best_piece != 'p':
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                                      else:
                                                        print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                                    else:
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                                      else:
                                                        print(indices_to_pos(target_row, target_col))
                                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                                    best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                                    if draw2:
                                                        current_score = 0.25
                                                        if current_score < previous_score:
                                                            previous_score = current_score
                                                            best_moves = [(row, col, new_row, new_col, piece)]
                                                        elif current_score == previous_score:
                                                            best_moves.append((row, col, new_row, new_col, piece))
                                                    else:
                                                        if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                                            checkmate2 = True
                                                        if not checkmate2:
                                                            if best_piece2 != 'P':
                                                              if board[target_row2][target_col2] in BLACK_PIECES:
                                                                print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                                              else:
                                                                print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                                            else:
                                                              if board[target_row2][target_col2] in BLACK_PIECES:
                                                                print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                                              else:
                                                                print(indices_to_pos(target_row2, target_col2))
                                                            _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                                            current_score = score(board, 'b')
                                                            for move in good_moves:
                                                                if (row, col, new_row, new_col, 'R', captured_piece) == move:
                                                                    current_score -= 0.5
                                                            print(current_score)
                                                            print()
                                                            _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                            if current_score < previous_score:
                                                                previous_score = current_score
                                                                best_moves = [(row, col, new_row, new_col, 'R')]
                                                            elif current_score == previous_score:
                                                                best_moves.append((row, col, new_row, new_col, 'R'))
                                                elif checkmate:
                                                    print_board(board)
                                                    print('CHECKMATE! you lose')
                                                    output = print_moves('w', number_of_moves, game_moves)
                                                    print(output.rstrip(' '), end='')
                                                    next_move = print_piece_move(board, piece, row, col, new_row, new_col, captured_piece, 'w')
                                                    print(' ' + next_move + '#')
                                                    return next_move
                                                    #sys.exit()
                                                elif bad_checkmate:
                                                    current_score = 1000
                                                    if current_score < previous_score:
                                                        previous_score = current_score
                                                        best_moves = [(row, col, new_row, new_col, 'R')]
                                                    elif current_score == previous_score:
                                                        best_moves.append((row, col, new_row, new_col, 'R'))
                                    board[row][col] = 'R'
                                    board[new_row][new_col] = captured_piece
                                    checkmate = False
                                    checkmate2 = False
                                    bad_checkmate = False
                                    stalemate = False
                                    position_history[pos_hash] -= 1

                                else:
                                    break
                                if board[new_row][new_col] in BLACK_PIECES:
                                    break
                            else:
                                break

                elif piece == 'Q':
                    directions = QUEEN_DELTAS
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        for i in range(1, 8):
                            new_row = row + i * direction[0]
                            new_col = col + i * direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                    captured_piece = board[new_row][new_col]
                                    if board[new_row][new_col] in BLACK_PIECES:
                                      print('Q' + 'x' + indices_to_pos(new_row, new_col))
                                    else:
                                      print('Q' + indices_to_pos(new_row, new_col))
                                    board[row][col] = '0'
                                    board[new_row][new_col] = 'Q'
                                    # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                    pos_hash = board_to_hash(board)
                                    position_history[pos_hash] += 1
                                    if position_history[pos_hash] >= 3:
                                        current_score = 0.25
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, 'Q')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, 'Q'))
                                    else:
                                        if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                            best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                            if draw:
                                                current_score = 0.25
                                                if current_score < previous_score:
                                                    previous_score = current_score
                                                    best_moves = [(row, col, new_row, new_col, piece)]
                                                elif current_score == previous_score:
                                                    best_moves.append((row, col, new_row, new_col, piece))
                                            else:
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                    black_king_row, black_king_col = find_king(board, 'b')
                                                    if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                                        checkmate = True
                                                    else:
                                                        stalemate = True
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                                    bad_checkmate = True
                                                if not checkmate and not bad_checkmate and not stalemate:
                                                    if best_piece != 'p':
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                                      else:
                                                        print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                                    else:
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                                      else:
                                                        print(indices_to_pos(target_row, target_col))
                                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                                    best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                                    if draw2:
                                                        current_score = 0.25
                                                        if current_score < previous_score:
                                                            previous_score = current_score
                                                            best_moves = [(row, col, new_row, new_col, piece)]
                                                        elif current_score == previous_score:
                                                            best_moves.append((row, col, new_row, new_col, piece))
                                                    else:
                                                        if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                                            checkmate2 = True
                                                        if not checkmate2:
                                                            if best_piece2 != 'P':
                                                              if board[target_row2][target_col2] in BLACK_PIECES:
                                                                print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                                              else:
                                                                print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                                            else:
                                                              if board[target_row2][target_col2] in BLACK_PIECES:
                                                                print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                                              else:
                                                                print(indices_to_pos(target_row2, target_col2))
                                                            _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                                            current_score = score(board, 'b')
                                                            for move in good_moves:
                                                                if (row, col, new_row, new_col, 'Q', captured_piece) == move:
                                                                    current_score -= 0.5
                                                            print(current_score)
                                                            print()
                                                            _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                            if current_score < previous_score:
                                                                previous_score = current_score
                                                                best_moves = [(row, col, new_row, new_col, 'Q')]
                                                            elif current_score == previous_score:
                                                                best_moves.append((row, col, new_row, new_col, 'Q'))
                                                elif checkmate:
                                                    print_board(board)
                                                    print('CHECKMATE! you lose')
                                                    output = print_moves('w', number_of_moves, game_moves)
                                                    print(output.rstrip(' '), end='')
                                                    next_move = print_piece_move(board, piece, row, col, new_row, new_col, captured_piece, 'w')
                                                    print(' ' + next_move + '#')
                                                    return next_move
                                                    #sys.exit()
                                                elif bad_checkmate:
                                                    current_score = 1000
                                                    if current_score < previous_score:
                                                        previous_score = current_score
                                                        best_moves = [(row, col, new_row, new_col, 'Q')]
                                                    elif current_score == previous_score:
                                                        best_moves.append((row, col, new_row, new_col, 'Q'))
                                    board[row][col] = 'Q'
                                    board[new_row][new_col] = captured_piece
                                    checkmate = False
                                    checkmate2 = False
                                    bad_checkmate = False
                                    stalemate = False
                                    position_history[pos_hash] -= 1

                                else:
                                    break
                                if board[new_row][new_col] in BLACK_PIECES:
                                    break
                            else:
                                break

                elif piece == 'K':
                    directions = [(1, 0), (-1, 0), (0, 1), (0, -1), (1, 1), (1, -1), (-1, 1), (-1, -1), '0-0', '0-0-0']
                    # OPTIMIZATION: Fixed order - no shuffle needed
                    for direction in directions:
                        if direction not in {'0-0', '0-0-0'}:
                            new_row = row + direction[0]
                            new_col = col + direction[1]
                            if 0 <= new_row < 8 and 0 <= new_col < 8:
                                if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                    captured_piece = board[new_row][new_col]
                                    if board[new_row][new_col] in BLACK_PIECES:
                                      print('K' + 'x' + indices_to_pos(new_row, new_col))
                                    else:
                                      print('K' + indices_to_pos(new_row, new_col))
                                    board[row][col] = '0'
                                    board[new_row][new_col] = 'K'
                                    # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                    pos_hash = board_to_hash(board)
                                    position_history[pos_hash] += 1
                                    if position_history[pos_hash] >= 3:
                                        current_score = 0.25
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, 'K')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, 'K'))
                                    else:
                                        white_king_row, white_king_col = find_king(board, 'w')
                                        if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                            best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                            if draw:
                                                current_score = 0.25
                                                if current_score < previous_score:
                                                    previous_score = current_score
                                                    best_moves = [(row, col, new_row, new_col, piece)]
                                                elif current_score == previous_score:
                                                    best_moves.append((row, col, new_row, new_col, piece))
                                            else:
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                    black_king_row, black_king_col = find_king(board, 'b')
                                                    if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                                        checkmate = True
                                                    else:
                                                        stalemate = True
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                                    bad_checkmate = True
                                                if not checkmate and not bad_checkmate and not stalemate:
                                                    if best_piece != 'p':
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                                      else:
                                                        print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                                    else:
                                                        if board[target_row][target_col] in WHITE_PIECES:
                                                          print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                                        else:
                                                          print(indices_to_pos(target_row, target_col))
                                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                                    best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                                    if draw2:
                                                        current_score = 0.25
                                                        if current_score < previous_score:
                                                            previous_score = current_score
                                                            best_moves = [(row, col, new_row, new_col, piece)]
                                                        elif current_score == previous_score:
                                                            best_moves.append((row, col, new_row, new_col, piece))
                                                    else:
                                                        if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                                            checkmate2 = True
                                                        if not checkmate2:
                                                            if best_piece2 != 'P':
                                                                if board[target_row2][target_col2] in BLACK_PIECES:
                                                                  print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                                                else:
                                                                  print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                                            else:
                                                                if board[target_row2][target_col2] in BLACK_PIECES:
                                                                  print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                                                else:
                                                                  print(indices_to_pos(target_row2, target_col2))
                                                            _apply_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2)
                                                            current_score = score(board, 'b')
                                                            for move in good_moves:
                                                                if (row, col, new_row, new_col, 'K', captured_piece) == move:
                                                                    current_score -= 0.5
                                                            print(current_score)
                                                            print()
                                                            _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                            if current_score < previous_score:
                                                                previous_score = current_score
                                                                best_moves = [(row, col, new_row, new_col, 'K')]
                                                            elif current_score == previous_score:
                                                                best_moves.append((row, col, new_row, new_col, 'K'))
                                                elif checkmate:
                                                    print_board(board)
                                                    print('CHECKMATE! you lose')
                                                    output = print_moves('w', number_of_moves, game_moves)
                                                    print(output.rstrip(' '), end='')
                                                    next_move = print_piece_move(board, piece, row, col, new_row, new_col, captured_piece, 'w')
                                                    print(' ' + next_move + '#')
                                                    return next_move
                                                    #sys.exit()
                                                elif bad_checkmate:
                                                    current_score = 1000
                                                    if current_score < previous_score:
                                                        previous_score = current_score
                                                        best_moves = [(row, col, new_row, new_col, 'K')]
                                                    elif current_score == previous_score:
                                                        best_moves.append((row, col, new_row, new_col, 'K'))
                                    board[row][col] = 'K'
                                    board[new_row][new_col] = captured_piece
                                    checkmate = False
                                    checkmate2 = False
                                    bad_checkmate = False
                                    stalemate = False
                                    white_king_row, white_king_col = find_king(board, 'w')
                                    position_history[pos_hash] -= 1
                        else:
                            if direction == '0-0' and can_castle(board, 'w', 'kingside'):
                                                print('0-0')
                                                board[0][4] = '0'
                                                board[0][6] = 'K'
                                                board[0][7] = '0'
                                                board[0][5] = 'R'
                                                white_king_row, white_king_col = 0, 6
                                                best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                    checkmate = True
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                                    bad_checkmate = True
                                                if not checkmate and not bad_checkmate:
                                                    if best_piece != 'p':
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                                      else:
                                                        print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                                    else:
                                                        if board[target_row][target_col] in WHITE_PIECES:
                                                          print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                                        else:
                                                          print(indices_to_pos(target_row, target_col))
                                                    board[best_row][best_col] = '0'
                                                    board[target_row][target_col] = best_piece
                                                    best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                                    if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                                        checkmate2 = True
                                                    if not checkmate2:
                                                        if best_piece2 != 'P':
                                                            if board[target_row2][target_col2] in BLACK_PIECES:
                                                              print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                                            else:
                                                              print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                                        else:
                                                            if board[target_row2][target_col2] in BLACK_PIECES:
                                                              print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                                            else:
                                                              print(indices_to_pos(target_row2, target_col2))
                                                        board[best_row2][best_col2] = '0'
                                                        board[target_row2][target_col2] = best_piece2
                                                        current_score = score(board, 'b')
                                                        print(current_score)
                                                        print()
                                                        _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                                        _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                        if current_score < previous_score:
                                                            previous_score = current_score
                                                            best_moves = [('0-0')]
                                                        elif current_score == previous_score:
                                                            best_moves.append(('0-0'))
                                                        board[0][6] = '0'
                                                        board[0][4] = 'K'
                                                        board[0][6] = '0'
                                                        board[0][7] = 'R'
                                                        board[0][5] = '0'
                                                        checkmate = False
                                                        checkmate2 = False
                                                        black_king_row, black_king_col = find_king(board, 'b')
                                                elif checkmate:
                                                        print_board(board)
                                                        print('CHECKMATE! you lose')
                                                        output = print_moves('w', number_of_moves, game_moves)
                                                        print(output.rstrip(' '), end='')
                                                        print(' 0-0' + '#')
                                                        return next_move
                                                        #sys.exit()

                            elif direction == '0-0-0' and can_castle(board, 'w', 'queenside'):
                                                print('0-0-0')
                                                board[0][4] = '0'
                                                board[0][2] = 'K'
                                                board[0][0] = '0'
                                                board[0][3] = 'R'
                                                white_king_row, white_king_col = 0, 2
                                                best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move_player_black(board)
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                    checkmate = True
                                                if best_row == best_col == target_row == target_col == best_piece == captured == '2':
                                                    bad_checkmate = True
                                                if not checkmate and not bad_checkmate:
                                                    if best_piece != 'p':
                                                      if board[target_row][target_col] in WHITE_PIECES:
                                                        print(best_piece.upper() + 'x' + indices_to_pos(target_row, target_col))
                                                      else:
                                                        print(best_piece.upper() + indices_to_pos(target_row, target_col))
                                                    else:
                                                        if board[target_row][target_col] in WHITE_PIECES:
                                                          print(indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col))
                                                        else:
                                                          print(indices_to_pos(target_row, target_col))
                                                    board[best_row][best_col] = '0'
                                                    board[target_row][target_col] = best_piece
                                                    best_row2, best_col2, target_row2, target_col2, best_piece2, captured2, draw2 = best_move2_black(board)
                                                    if best_row2 == best_col2 == target_row2 == target_col2 == best_piece2 == captured2 == '1':
                                                        checkmate2 = True
                                                    if not checkmate2:
                                                        if best_piece2 != 'P':
                                                            if board[target_row2][target_col2] in BLACK_PIECES:
                                                              print(best_piece2.upper() + 'x' + indices_to_pos(target_row2, target_col2))
                                                            else:
                                                              print(best_piece2.upper() + indices_to_pos(target_row2, target_col2))
                                                        else:
                                                            if board[target_row2][target_col2] in BLACK_PIECES:
                                                              print(indices_to_pos_col(best_col2) + 'x' + indices_to_pos(target_row2, target_col2))
                                                            else:
                                                              print(indices_to_pos(target_row2, target_col2))
                                                        board[best_row2][best_col2] = '0'
                                                        board[target_row2][target_col2] = best_piece2
                                                        current_score = score(board, 'b')
                                                        print(current_score)
                                                        print()
                                                        _undo_engine_reply_move(board, best_row2, best_col2, target_row2, target_col2, best_piece2, captured2)
                                                        _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                        if current_score < previous_score:
                                                            previous_score = current_score
                                                            best_moves = [('0-0-0')]
                                                        elif current_score == previous_score:
                                                            best_moves.append(('0-0-0'))
                                                        board[0][4] = 'K'
                                                        board[0][2] = '0'
                                                        board[0][0] = 'R'
                                                        board[0][3] = '0'

                                                        checkmate = False
                                                        checkmate2 = False
                                                        white_king_row, white_king_col = find_king(board, 'b')
                                                elif checkmate:
                                                    print_board(board)
                                                    print('CHECKMATE! you lose')
                                                    output = print_moves('w', number_of_moves, game_moves)
                                                    print(output.rstrip(' '), end='')
                                                    print(' 0-0-0' + '#')
                                                    return next_move
                                                    #sys.exit()

    move_played = None  # Initialize move_played
    best_move = None  # Initialize best_move
    if result_scores:
        best_move = _pick_best_move_from_scores(result_scores, pick_lowest_score=True)
        previous_score = min(result_scores.values())
        if best_move != '0-0' and best_move != '0-0-0':
            best_row, best_col, target_row, target_col, best_piece = best_move
            if best_piece == 'en_passant_minus':
                en_passant = 'false'
                board[target_row][target_col] = 'P'
                board[best_row][best_col] = '0'
                board[best_row][best_col-1] = '0'
                if blind != 'y':
                    print_board(board)
                    print()
                    print(str(white_move_count+1) + '. ', end='')
                move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col)
                print(move_played)
            elif best_piece == 'en_passant_plus':
                en_passant = 'false'
                board[target_row][target_col] = 'P'
                board[best_row][best_col] = '0'
                board[best_row][best_col+1] = '0'
                if blind != 'y':
                    print_board(board)
                    print()
                    print(str(white_move_count+1) + '. ', end='')
                move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col)
                print(move_played)
            else:
                captured_piece = board[target_row][target_col]
                piece = board[target_row][target_col]
                source_piece = board[best_row][best_col]
                board_before = fast_copy_board(board)
                board[best_row][best_col] = '0'
                board[target_row][target_col] = best_piece
                if blind != 'y':
                    print_board(board)
                    print()
                    print(str(white_move_count+1) + '. ', end='')
                if best_piece == 'K':
                    king_move_white = 1
                black_king_row, black_king_col = find_king(board, 'b')
                if _is_white_pawn_promotion_move(best_row, source_piece, target_row):
                    promotion_piece = best_piece if best_piece in WHITE_PROMOTION_PIECES else 'Q'
                    board[target_row][target_col] = promotion_piece
                    if blind != 'y':
                        print_board(board)
                        print()
                        print(str(white_move_count+1) + '. ', end='')
                    if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                        if piece in BLACK_PIECES:
                            move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + '=' + promotion_piece + '+'
                            print(move_played)
                        else:
                            move_played = indices_to_pos(target_row, target_col) + '=' + promotion_piece + '+'
                            print(move_played)
                    else:
                        if piece in BLACK_PIECES:
                            move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + '=' + promotion_piece
                            print(move_played)
                        else:
                            move_played = indices_to_pos(target_row, target_col) + '=' + promotion_piece
                            print(move_played)
                    en_passant = 'false'
                else:
                    if is_protected_piece(board, target_row, target_col, best_piece):
                        disambiguation = get_move_disambiguation(board_before, best_piece, best_row, best_col, target_row, target_col)
                        if piece in BLACK_PIECES:
                            move_played = best_piece.upper() + disambiguation + 'x' + indices_to_pos(target_row, target_col)
                        else:
                            move_played = best_piece.upper() + disambiguation + indices_to_pos(target_row, target_col)
                        if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                            move_played += '+'
                        print(move_played)
                        en_passant = 'false'
                    else:
                        if is_king_in_check(board, black_king_row, black_king_col, 'b'):
                            if best_piece != 'P':
                                  if piece in BLACK_PIECES:
                                    move_played = best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + '+'
                                    print(move_played)
                                  else:
                                    move_played = best_piece.upper() + indices_to_pos(target_row, target_col) + '+'
                                    print(move_played)
                            else:
                                  if piece in BLACK_PIECES:
                                    move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + '+'
                                    print(move_played)
                                  else:
                                    move_played = indices_to_pos(target_row, target_col) + '+'
                                    print(move_played)
                        else:
                            if best_piece != 'P':
                                  if piece in BLACK_PIECES:
                                    move_played = best_piece.upper() + 'x' + indices_to_pos(target_row, target_col)
                                    print(move_played)
                                  else:
                                    move_played = best_piece.upper() + indices_to_pos(target_row, target_col)
                                    print(move_played)
                            else:
                                  if piece in BLACK_PIECES:
                                    move_played = indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col)
                                    print(move_played)
                                  else:
                                    move_played = indices_to_pos(target_row, target_col)
                                    print(move_played)
                        if best_piece == 'P' and best_row == 1 and target_row == 3:
                            en_passant = best_col
                        else:
                            en_passant = 'false'
        if best_move == '0-0':
            en_passant = 'false'
            castled_white = True
            move_played = '0-0'
            king_move_white = 1
            board[0][4] = '0'
            board[0][7] = '0'
            board[0][6] = 'K'
            board[0][5] = 'R'
            if blind != 'y':
                print_board(board)
                print()
                print(str(white_move_count + 1) + '. ', end='')
            print('0-0')
        elif best_move == '0-0-0':
            en_passant = 'false'
            castled_white = True
            king_move_white = 1
            move_played = '0-0-0'
            board[0][4] = '0'
            board[0][0] = '0'
            board[0][2] = 'K'
            board[0][3] = 'R'
            if blind != 'y':
                print_board(board)
                print()
                print(str(white_move_count + 1) + '. ', end='')
            print('0-0-0')
        if blind != 'y':
            print(previous_score)
            print()
        game_moves.append(move_played)
        number_of_moves += 1
        white_move_count += 1  # Increment white's move count
        output = print_moves('b', number_of_moves, game_moves)
        if blind != 'y':
            print(output)
        is_draw(board)
        # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
        pos_hash = board_to_hash(board)
        position_history[pos_hash] += 1
        if position_history[pos_hash] >= 3:
            print('Draw by Repetition')
        if best_move and best_move not in {'0-0-0', '0-0'}:
            if best_piece in {'P', 'en_passant_minus', 'en_passant_plus'} or best_piece in WHITE_PROMOTION_PIECES or (move_played and 'x' in move_played):
                fifty_move_rule = 0
        if move_played is None:
            # This should never happen, but provides a fallback
            print("ERROR: move_played was None in best_move_black")
            return None
        return move_played

def best_move_player_black(board):
    black_king_row, black_king_col = find_king(board, 'b')
    checkmate = False
    promotion = False
    previous_score = -6000
    best_moves = []
    rows = BOARD_ROWS
    cols = BOARD_COLS

    for row in rows:
        row_data = board[row]
        for col in cols:
            piece = row_data[col]
            if piece == 'p':
                # OPTIMIZATION: Fixed order - captures first (3,4), then advances (1,2) for better move ordering
                directions = [3, 4, 1, 2]
                for direction in directions:
                    if direction == 1 and row == 6 and board[row-2][col] == '0' and board[row-1][col] == '0':
                        board[row][col] = '0'
                        board[row-2][col] = 'p'
                        if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                            best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move2_black(board)
                            if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                checkmate = True
                            if not checkmate:
                                _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                current_score = score(board, 'b')
                                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                if current_score > previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, row-2, col, 'p')]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, row-2, col, 'p'))
                                    if best_piece != 'P':
                                      if board[target_row][target_col] in BLACK_PIECES:
                                        analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                      else:
                                        analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                    else:
                                        if board[target_row][target_col] in BLACK_PIECES:
                                          analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                        else:
                                          analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                            else:
                                board[row][col] = 'p'
                                board[row-2][col] = '0'
                                checkmate = False
                                return '2', '2', '2', '2', '2', '2', False
                        board[row][col] = 'p'
                        board[row-2][col] = '0'
                        checkmate = False

                    elif direction == 2 and row > 0 and board[row-1][col] == '0':
                        board[row][col] = '0'
                        promotion_choices = BLACK_PROMOTION_PIECES if row - 1 == 0 else ('p',)
                        for promoted_piece in promotion_choices:
                            board[row-1][col] = promoted_piece
                            if row - 1 == 0:
                                promotion = True
                            if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move2_black(board)
                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                    checkmate = True
                                if not checkmate:
                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                    current_score = score(board, 'b')
                                    _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, row-1, col, promoted_piece)]
                                        if best_piece != 'P':
                                          if board[target_row][target_col] in BLACK_PIECES:
                                            analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                        else:
                                          if board[target_row][target_col] in BLACK_PIECES:
                                            analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, row-1, col, promoted_piece))
                                else:
                                    board[row][col] = 'p'
                                    board[row-1][col] = '0'
                                    checkmate = False
                                    return '2', '2', '2', '2', '2', '2', False
                        board[row][col] = 'p'
                        board[row-1][col] = '0'
                        checkmate = False

                    elif direction == 3 and row > 0 and col > 0 and board[row-1][col-1] in WHITE_PIECES:
                        captured_piece = board[row-1][col-1]
                        board[row][col] = '0'
                        promotion_choices = BLACK_PROMOTION_PIECES if row - 1 == 0 else ('p',)
                        for promoted_piece in promotion_choices:
                            board[row-1][col-1] = promoted_piece
                            if row - 1 == 0:
                                promotion = True
                            if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move2_black(board)
                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                    checkmate = True
                                if not checkmate:
                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                    current_score = score(board, 'b')
                                    _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, row-1, col-1, promoted_piece)]
                                        if best_piece != 'P':
                                          if board[target_row][target_col] in BLACK_PIECES:
                                            analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                        else:
                                          if board[target_row][target_col] in BLACK_PIECES:
                                            analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, row-1, col-1, promoted_piece))
                                else:
                                    board[row][col] = 'p'
                                    board[row-1][col-1] = captured_piece
                                    checkmate = False
                                    return '2', '2', '2', '2', '2', '2', False
                        board[row][col] = 'p'
                        board[row-1][col-1] = captured_piece
                        checkmate = False

                    elif direction == 4 and row > 0 and col < 7 and board[row-1][col+1] in WHITE_PIECES:
                        captured_piece = board[row-1][col+1]
                        board[row][col] = '0'
                        promotion_choices = BLACK_PROMOTION_PIECES if row - 1 == 0 else ('p',)
                        for promoted_piece in promotion_choices:
                            board[row-1][col+1] = promoted_piece
                            if row - 1 == 0:
                                promotion = True
                            if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move2_black(board)
                                if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                    checkmate = True
                                if not checkmate:
                                    _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                    current_score = score(board, 'b')
                                    _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, row-1, col+1, promoted_piece)]
                                        if best_piece != 'P':
                                          if board[target_row][target_col] in BLACK_PIECES:
                                            analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                        else:
                                          if board[target_row][target_col] in BLACK_PIECES:
                                            analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                          else:
                                            analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, row-1, col+1, promoted_piece))
                                else:
                                    board[row][col] = 'p'
                                    board[row-1][col+1] = captured_piece
                                    checkmate = False
                                    return '2', '2', '2', '2', '2', '2', False
                        board[row][col] = 'p'
                        board[row-1][col+1] = captured_piece
                        checkmate = False

            elif piece == 'n':
                directions = KNIGHT_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                            captured_piece = board[new_row][new_col]
                            board[row][col] = '0'
                            board[new_row][new_col] = 'n'
                            # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                            pos_hash = board_to_hash(board)
                            position_history[pos_hash] += 1
                            if position_history[pos_hash] >= 3:
                                current_score = -0.25
                                if current_score > previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, new_row, new_col, piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, new_row, new_col, piece))
                            else:
                                if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                    best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move2_black(board)
                                    if draw:
                                        current_score = -0.25
                                        if current_score > previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, piece)]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, piece))
                                    else:
                                        if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                            checkmate = True
                                            # debug removed
                                        if not checkmate:
                                            _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                            current_score = score(board, 'b')
                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                            if current_score > previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, new_row, new_col, 'n')]
                                                if best_piece != 'P':
                                                  if board[target_row][target_col] in BLACK_PIECES:
                                                    analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                  else:
                                                    analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                else:
                                                    if board[target_row][target_col] in BLACK_PIECES:
                                                      analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                      analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, new_row, new_col, 'n'))
                                        else:
                                            board[row][col] = 'n'
                                            board[new_row][new_col] = captured_piece
                                            checkmate = False
                                            return '2', '2', '2', '2', '2', '2', False
                            board[row][col] = 'n'
                            board[new_row][new_col] = captured_piece
                            checkmate = False
                            position_history[pos_hash] -= 1

            elif piece == 'b':
                directions = BISHOP_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'b'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = -0.25
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                        best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move2_black(board)
                                        if draw:
                                            current_score = -0.25
                                            if current_score > previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, new_row, new_col, piece)]
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, new_row, new_col, piece))
                                        else:
                                            if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                checkmate = True
                                                # debug removed
                                            if not checkmate:
                                                _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                                current_score = score(board, 'b')
                                                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                if current_score > previous_score:
                                                    previous_score = current_score
                                                    best_moves = [(row, col, new_row, new_col, 'b')]
                                                    if best_piece != 'P':
                                                      if board[target_row][target_col] in BLACK_PIECES:
                                                        analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                      else:
                                                        analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                        if board[target_row][target_col] in BLACK_PIECES:
                                                          analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                        else:
                                                          analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                                elif current_score == previous_score:
                                                    best_moves.append((row, col, new_row, new_col, 'b'))
                                            else:
                                                board[row][col] = 'b'
                                                board[new_row][new_col] = captured_piece
                                                checkmate = False
                                                return '2', '2', '2', '2', '2', '2', False
                                board[row][col] = 'b'
                                board[new_row][new_col] = captured_piece
                                checkmate = False
                                position_history[pos_hash] -= 1
                            else:
                                break
                            if board[new_row][new_col] in WHITE_PIECES:
                                break
                        else:
                            break

            elif piece == 'r':
                directions = ROOK_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'r'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = -0.25
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                        best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move2_black(board)
                                        if draw:
                                            current_score = -0.25
                                            if current_score > previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, new_row, new_col, piece)]
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, new_row, new_col, piece))
                                        else:
                                            if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                checkmate = True
                                                # debug removed
                                            if not checkmate:
                                                if best_piece != 'P':
                                                  if board[target_row][target_col] in BLACK_PIECES:
                                                    analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                  else:
                                                    analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                else:
                                                    if board[target_row][target_col] in BLACK_PIECES:
                                                      analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                      analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                                _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                                current_score = score(board, 'b')
                                                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                if current_score > previous_score:
                                                    previous_score = current_score
                                                    best_moves = [(row, col, new_row, new_col, 'r')]
                                                    if best_piece != 'p':
                                                      if board[target_row][target_col] in BLACK_PIECES:
                                                        analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                      else:
                                                        analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                        if board[target_row][target_col] in BLACK_PIECES:
                                                          analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                        else:
                                                          analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                                elif current_score == previous_score:
                                                    best_moves.append((row, col, new_row, new_col, 'r'))
                                            else:
                                                board[row][col] = 'r'
                                                board[new_row][new_col] = captured_piece
                                                checkmate = False
                                                return '2', '2', '2', '2', '2', '2', False
                                board[row][col] = 'r'
                                board[new_row][new_col] = captured_piece
                                checkmate = False
                                position_history[pos_hash] -= 1
                            else:
                                break
                            if board[new_row][new_col] in WHITE_PIECES:
                                break
                        else:
                            break

            elif piece == 'q':
                directions = QUEEN_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'q'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = -0.25
                                    if current_score > previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                        best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move2_black(board)
                                        if draw:
                                            current_score = -0.25
                                            if current_score > previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, new_row, new_col, piece)]
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, new_row, new_col, piece))
                                        else:
                                            if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                                checkmate = True
                                                # debug removed
                                            if not checkmate:
                                                _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                                current_score = score(board, 'b')
                                                _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                                if current_score > previous_score:
                                                    previous_score = current_score
                                                    best_moves = [(row, col, new_row, new_col, 'q')]
                                                    if best_piece != 'P':
                                                      if board[target_row][target_col] in BLACK_PIECES:
                                                        analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                      else:
                                                        analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                        if board[target_row][target_col] in BLACK_PIECES:
                                                          analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                        else:
                                                          analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                                elif current_score == previous_score:
                                                    best_moves.append((row, col, new_row, new_col, 'q'))
                                            else:
                                                board[row][col] = 'q'
                                                board[new_row][new_col] = captured_piece
                                                checkmate = False
                                                return '2', '2', '2', '2', '2', '2', False
                                board[row][col] = 'q'
                                board[new_row][new_col] = captured_piece
                                checkmate = False
                                position_history[pos_hash] -= 1
                            else:
                                break
                            if board[new_row][new_col] in WHITE_PIECES:
                                break
                        else:
                            break

            elif piece == 'k':
                directions = QUEEN_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in {'0', 'P', 'N', 'B', 'R', 'Q'}:
                            captured_piece = board[new_row][new_col]
                            board[row][col] = '0'
                            board[new_row][new_col] = 'k'
                            # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                            pos_hash = board_to_hash(board)
                            position_history[pos_hash] += 1
                            if position_history[pos_hash] >= 3:
                                current_score = -0.25
                                if current_score > previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, new_row, new_col, piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, new_row, new_col, piece))
                            else:
                                black_king_row, black_king_col = find_king(board, 'b')
                                if not is_king_in_check(board, black_king_row, black_king_col, 'b'):
                                    best_row, best_col, target_row, target_col, best_piece, captured, draw = best_move2_black(board)
                                    if draw:
                                        current_score = -0.25
                                        if current_score > previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, piece)]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, piece))
                                    else:
                                        if best_row == best_col == target_row == target_col == best_piece == captured == '1':
                                            checkmate = True
                                        if not checkmate:
                                            _apply_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece)
                                            current_score = score(board, 'b')
                                            _undo_engine_reply_move(board, best_row, best_col, target_row, target_col, best_piece, captured)
                                            if current_score > previous_score:
                                                previous_score = current_score
                                                best_moves = [(row, col, new_row, new_col, 'k')]
                                                if best_piece != 'P':
                                                  if board[target_row][target_col] in BLACK_PIECES:
                                                    analized = ('(' + best_piece.upper() + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                  else:
                                                    analized = ('(' + best_piece.upper() + indices_to_pos(target_row, target_col) + ')')
                                                else:
                                                    if board[target_row][target_col] in BLACK_PIECES:
                                                      analized = ('(' + indices_to_pos_col(best_col) + 'x' + indices_to_pos(target_row, target_col) + ')')
                                                    else:
                                                      analized = ('(' + indices_to_pos(target_row, target_col) + ')')
                                            elif current_score == previous_score:
                                                best_moves.append((row, col, new_row, new_col, 'k'))
                                        else:
                                            board[row][col] = 'k'
                                            board[new_row][new_col] = captured_piece
                                            checkmate = False
                                            black_king_row, black_king_col = find_king(board, 'b')
                                            return '2', '2', '2', '2', '2', '2', False
                            board[row][col] = 'k'
                            board[new_row][new_col] = captured_piece
                            checkmate = False
                            black_king_row, black_king_col = find_king(board, 'b')
                            position_history[pos_hash] -= 1

    if best_moves:
        best_move = random.choice(best_moves)
        best_row, best_col, target_row, target_col, best_piece = best_move
        captured_piece = board[target_row][target_col]
        # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
        pos_hash = board_to_hash(board)
        position_history[pos_hash] += 1
        if position_history[pos_hash] >= 3:
            draw = True
        else:
            draw = False
        position_history[pos_hash] -= 1
        return best_row, best_col, target_row, target_col, best_piece, captured_piece, draw
    else:
        return '1', '1', '1', '1', '1', '1', False

def best_move2_black(board):
    white_king_row, white_king_col = find_king(board, 'w')
    promotion = False
    previous_score = 6000
    best_moves = []
    rows = BOARD_ROWS
    cols = BOARD_COLS

    for row in rows:
        row_data = board[row]
        for col in cols:
            piece = row_data[col]
            if piece == 'P':
                # OPTIMIZATION: Fixed order - captures first (3,4), then advances (1,2) for better move ordering
                directions = [3, 4, 1, 2]
                for direction in directions:
                    if direction == 1 and row == 1 and board[row+2][col] == '0' and board[row+1][col] == '0':
                        board[row][col] = '0'
                        board[row+2][col] = 'P'
                        if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                            current_score = score(board, 'b')
                            if current_score < previous_score:
                                previous_score = current_score
                                best_moves = [(row, col, row+2, col, 'P')]
                            elif current_score == previous_score:
                                best_moves.append((row, col, row+2, col, 'P'))
                        board[row][col] = 'P'
                        board[row+2][col] = '0'

                    elif direction == 2 and row < 7 and board[row+1][col] == '0':
                        board[row][col] = '0'
                        promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                        for promoted_piece in promotion_choices:
                            board[row+1][col] = promoted_piece
                            if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                current_score = score(board, 'b')
                                if current_score < previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, row+1, col, promoted_piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, row+1, col, promoted_piece))
                        board[row][col] = 'P'
                        board[row+1][col] = '0'

                    elif direction == 3 and row < 7 and col > 0 and board[row+1][col-1] in BLACK_PIECES:
                        captured_piece = board[row+1][col-1]
                        board[row][col] = '0'
                        promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                        for promoted_piece in promotion_choices:
                            board[row+1][col-1] = promoted_piece
                            if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                current_score = score(board, 'b')
                                if current_score < previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, row+1, col-1, promoted_piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, row+1, col-1, promoted_piece))
                        board[row][col] = 'P'
                        board[row+1][col-1] = captured_piece

                    elif direction == 4 and row < 7 and col < 7 and board[row+1][col+1] in BLACK_PIECES:
                        captured_piece = board[row+1][col+1]
                        board[row][col] = '0'
                        promotion_choices = WHITE_PROMOTION_PIECES if row + 1 == 7 else ('P',)
                        for promoted_piece in promotion_choices:
                            board[row+1][col+1] = promoted_piece
                            if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                current_score = score(board, 'b')
                                if current_score < previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, row+1, col+1, promoted_piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, row+1, col+1, promoted_piece))
                        board[row][col] = 'P'
                        board[row+1][col+1] = captured_piece

            elif piece == 'N':
                directions = KNIGHT_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                            captured_piece = board[new_row][new_col]
                            board[row][col] = '0'
                            board[new_row][new_col] = 'N'
                            # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                            pos_hash = board_to_hash(board)
                            position_history[pos_hash] += 1
                            if position_history[pos_hash] >= 3:
                                current_score = 0.25
                                if current_score < previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, new_row, new_col, piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, new_row, new_col, piece))
                            else:
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    current_score = score(board, 'b')
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, 'N')]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, 'N'))
                            board[row][col] = 'N'
                            board[new_row][new_col] = captured_piece
                            position_history[pos_hash] -= 1

            elif piece == 'B':
                directions = BISHOP_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'B'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = 0.25
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        current_score = score(board, 'b')
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, 'B')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, 'B'))
                                board[row][col] = 'B'
                                board[new_row][new_col] = captured_piece
                                position_history[pos_hash] -= 1
                            else:
                                break
                            if board[new_row][new_col] in BLACK_PIECES:
                                break
                        else:
                            break

            elif piece == 'R':
                directions = ROOK_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'R'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = 0.25
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        current_score = score(board, 'b')
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, 'R')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, 'R'))
                                board[row][col] = 'R'
                                board[new_row][new_col] = captured_piece
                                position_history[pos_hash] -= 1
                            else:
                                break
                            if board[new_row][new_col] in BLACK_PIECES:
                                break
                        else:
                            break

            elif piece == 'Q':
                directions = QUEEN_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    for i in range(1, 8):
                        new_row = row + i * direction[0]
                        new_col = col + i * direction[1]
                        if 0 <= new_row < 8 and 0 <= new_col < 8:
                            if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                                captured_piece = board[new_row][new_col]
                                board[row][col] = '0'
                                board[new_row][new_col] = 'Q'
                                # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                                pos_hash = board_to_hash(board)
                                position_history[pos_hash] += 1
                                if position_history[pos_hash] >= 3:
                                    current_score = 0.25
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, piece)]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, piece))
                                else:
                                    if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                        current_score = score(board, 'b')
                                        if current_score < previous_score:
                                            previous_score = current_score
                                            best_moves = [(row, col, new_row, new_col, 'Q')]
                                        elif current_score == previous_score:
                                            best_moves.append((row, col, new_row, new_col, 'Q'))
                                board[row][col] = 'Q'
                                board[new_row][new_col] = captured_piece
                                position_history[pos_hash] -= 1
                            else:
                                break
                            if board[new_row][new_col] in BLACK_PIECES:
                                break
                        else:
                            break

            elif piece == 'K':
                directions = QUEEN_DELTAS
                # OPTIMIZATION: Fixed order - no shuffle needed
                for direction in directions:
                    new_row = row + direction[0]
                    new_col = col + direction[1]
                    if 0 <= new_row < 8 and 0 <= new_col < 8:
                        if board[new_row][new_col] in {'0', 'p', 'n', 'b', 'r', 'q'}:
                            captured_piece = board[new_row][new_col]
                            board[row][col] = '0'
                            board[new_row][new_col] = 'K'
                            # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
                            pos_hash = board_to_hash(board)
                            position_history[pos_hash] += 1
                            if position_history[pos_hash] >= 3:
                                current_score = 0.25
                                if current_score < previous_score:
                                    previous_score = current_score
                                    best_moves = [(row, col, new_row, new_col, piece)]
                                elif current_score == previous_score:
                                    best_moves.append((row, col, new_row, new_col, piece))
                            else:
                                white_king_row, white_king_col = find_king(board, 'w')
                                if not is_king_in_check(board, white_king_row, white_king_col, 'w'):
                                    current_score = score(board, 'b')
                                    if current_score < previous_score:
                                        previous_score = current_score
                                        best_moves = [(row, col, new_row, new_col, 'K')]
                                    elif current_score == previous_score:
                                        best_moves.append((row, col, new_row, new_col, 'K'))
                            board[row][col] = 'K'
                            board[new_row][new_col] = captured_piece
                            white_king_row, white_king_col = find_king(board, 'w')
                            position_history[pos_hash] -= 1

    if best_moves:
        best_move = random.choice(best_moves)
        best_row2, best_col2, target_row2, target_col2, best_piece2 = best_move
        captured_piece2 = board[target_row2][target_col2]
        # OPTIMIZATION: Use tuple for faster hashing instead of string concatenation
        pos_hash = board_to_hash(board)
        position_history[pos_hash] += 1
        if position_history[pos_hash] >= 3:
            draw = True
        else:
            draw = False
        position_history[pos_hash] -= 1
        return best_row2, best_col2, target_row2, target_col2, best_piece2, captured_piece2, draw
    else:
        return '1', '1', '1', '1', '1', '1', False

def train(board):
    good_moves = []
    while True:
        piece = input('What piece: ')
        from_square = input('From what square: ').strip().lower()
        to_square = input('To what square: ').strip().lower()
        captured_piece = input('Capturing what piece: ')
        from_row, from_col = pos_to_indices(from_square)
        to_row, to_col = pos_to_indices(to_square)
        good_moves.append((from_row, from_col, to_row, to_col, piece, captured_piece))
        if input('Continue or end? ') == 'end':
            break
    print(good_moves)

def game_loop():
    answer = input('Play or Score? ')
    if answer.lower() in {'t', 'train', 'not play'}:
        good_moves = train(board)
    elif answer.lower() in {'score', 's'}:
        print_board(board)
        current_score = score(board, 'w')
        print(current_score)
    elif answer == 'k':
        game_moves = ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6']
        output = print_moves('b', 3, game_moves)
        output = output.strip(' ')
        print('[' + output + ']')
    else:
        answer2 = input('Do you want to play as white, black, or bots?')

        if answer2 in {'random', 'r'}:
            number = random.randint(1, 2)
            if number == 2:
                answer2 = 'w'
        if answer2 in {'white', 'w'}:
            print_board(board)
            for _ in range(300):
                white_king_row, white_king_col = find_king(board, 'w')
                black_king_row, black_king_col = find_king(board, 'b')
                if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                    print("White king is in check!")
                    best_move_black(board, 'False', 'false')
                elif is_king_in_check(board, black_king_row, black_king_col, 'b'):
                    print("Black king is in check!")
                    players_turn_white(board)
                else:
                    players_turn_white(board)
        elif answer2 in {'bots', 'bot', 'b'}:
            for _ in range(300):
                white_king_row, white_king_col = find_king(board, 'w')
                black_king_row, black_king_col = find_king(board, 'b')
                if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                    print("White king is in check!")
                elif is_king_in_check(board, black_king_row, black_king_col, 'b'):
                    print("Black king is in check!")
                    best_move_function(board, 'True', 'none', 'false')
                else:
                    best_move_function(board, 'True', 'none', 'false')
        else:
            for _ in range(300):
                white_king_row, white_king_col = find_king(board, 'w')
                black_king_row, black_king_col = find_king(board, 'b')
                if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                    print("White king is in check!")
                    players_turn(board)
                elif is_king_in_check(board, black_king_row, black_king_col, 'b'):
                    print("Black king is in check!")
                    best_move_function(board, 'False', 'none', 'false')
                else:
                    best_move_function(board, 'False', 'none', 'false')
def game_loop2():
    answer2 = 'w'

    if answer2 in {'random', 'r'}:
        number = random.randint(1, 2)
        if number == 2:
            answer2 = 'w'
    if answer2 in {'white', 'w'}:
        print_board(board)
        for _ in range(300):
            white_king_row, white_king_col = find_king(board, 'w')
            black_king_row, black_king_col = find_king(board, 'b')
            if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                print("White king is in check!")
                best_move_black(board, 'False', 'false')
            elif is_king_in_check(board, black_king_row, black_king_col, 'b'):
                print("Black king is in check!")
                players_turn_white(board)
            else:
                players_turn_white(board)
    else:
        for _ in range(300):
            white_king_row, white_king_col = find_king(board, 'w')
            black_king_row, black_king_col = find_king(board, 'b')
            if is_king_in_check(board, white_king_row, white_king_col, 'w'):
                print("White king is in check!")
                players_turn(board)
            elif is_king_in_check(board, black_king_row, black_king_col, 'b'):
                print("Black king is in check!")
                best_move_function(board, 'False', 'none', 'false')
            else:
                best_move_function(board, 'False', 'none', 'false')
_clear_engine_caches()
initialize_board()
