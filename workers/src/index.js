// Cloudflare Workers entry point for Chess Engine Accounts

import {
  getDailyChallengeIdsForUtcDate,
  mergeDailyStatsForSync,
  utcDateString,
  DAILY_CHALLENGE_DIGEST_BLURBS,
  DAILY_CHALLENGE_CARD_INFO,
} from './daily-challenge-picker.js';
import { DISPOSABLE_EMAIL_DOMAINS } from './disposable-email-domains.js';
import {
  SPORTS_DIGEST_TEAM_CATALOG,
  SPORTS_DIGEST_LEAGUES,
  SPORTS_DIGEST_PRESETS,
  SPORTS_DIGEST_MAX_TEAMS,
  SPORTS_DIGEST_MAX_CUSTOM_TIMES,
  getSportsDigestTeamCatalog,
  getSportsDigestLeagues,
  normalizeSportsDigestPrefs,
  normalizeTeamIdsOrdered,
  resolveDigestTeamDisplayRows,
  resolveScheduleTimes,
  validateSportsDigestSave,
} from './sports-digest-teams.js';
import {
  chicagoDateYmd,
  chicagoTimeHm,
  chicagoWeekdayIndex,
  SPORTS_DIGEST_TIME_ZONE,
} from './sports-digest-timezone.js';
import {
  applySendKey,
  fetchSportsDigestEmailContent,
  getSportsDigestCronTick,
  MAX_DIGEST_LOOKBACK_MS,
  migrateSubscriberSendState,
  resolveSubscriberSinceMs,
  subscriberAlreadySent,
  SPORTS_DIGEST_QUARTER_CRON,
  SPORTS_DIGEST_SCHEDULE_EPOCH,
  subscriberMissedSlotSendKey,
  subscriberSendKey,
} from './sports-digest-send.js';
import { handleTetherRequest, backfillUserTetherToD1 } from './tether.js';
export { TetherProject, TetherSync } from './tether.js';
import { d1CountProjectsForUser, d1CountInboxTasksForUser, d1CountProjects } from './tether-d1.js';
import { d1CountDecksForUser, d1CountCardsForUser } from './deck-d1.js';
import { handlePlatterRequest } from './platter.js';
import { handleDeckShareRequest, handleDeckSendCopyRequest, hydrateDeckDataForUser, processDeckSyncPayload, buildDeckSyncFingerprintForUser, getDeckDataForUser, DeckShare, backfillUserDeckToD1 } from './deck.js';
export { PlatterMenu } from './platter.js';
export { DeckShare } from './deck.js';
import { handleDinoRequest } from './dino.js';
export { DinoGame, DinoLobby } from './dino.js';
import { handleHearthholdRequest } from './hearthhold.js';
import { handleAtlantisRequest } from './atlantis.js';
import { handleCauldronRequest } from './cauldron.js';
import { handleLabOnlineRequest } from './lab-online.js';
import { handleHeroesRequest } from './heroes.js';
import { handleMasqueradeRequest } from './masquerade.js';
import {
  handleBoardGamesRequest,
  handleBoardSavesDO,
  deleteBoardSaves,
  combinedHistory,
  onlineGames,
  savedGames,
} from './board-games.js';
import { FantasyLeagueStore, handleFantasyRequest, processScheduledFantasyWaivers } from './fantasy.js';
export { HearthholdGame, HearthholdLobby } from './hearthhold.js';
export { LabGame, LabLobby } from './lab-online.js';
export { FantasyLeagueStore };
import { handleLinkRequest, handleLinkConsumeBridge, handleInternalUserProfile } from './link.js';
import { handleSessionHandoff, handleSessionRedeem } from './session-handoff.js';
import {
  getAppDataKey,
  encryptDeckBlob,
  decryptDeckBlob,
  encryptInboxTasks,
  decryptInboxTasks,
} from './app-data-crypto.js';
import { markPresent, checkPresent, isPresentByUserId } from './presence.js';

/** Stored on `emailPreferences.digestTimeZone` for compatibility; digest send time uses UTC (see `getDigestSendUtcHM`). */
const DEFAULT_DIGEST_TIMEZONE = 'Etc/UTC';

const HEADER_NAV_DEFAULT_IDS = ['home', 'labs', 'projects', 'chessEngine', 'account'];
const HEADER_NAV_ALLOWED_IDS = new Set([
  'home',
  'labs',
  'account',
  'chessEngine',
  'projects',
  'chessShop',
  'chessLeaderboard',
  'chessSeasonTrack',
  'achievements',
  'trifangx',
  'codingLab',
  'roboticsLab',
  'musicLab',
  'languageLab',
  'writingLab',
  'ahrensGames',
  'dungeonGame',
  'classify',
  'tether',
  'link',
  'sportsDigest',
  'platter',
  'deck',
  'spud',
  'lotr',
  'kyrachyng',
  'contact',
]);

function sanitizeHeaderNavItems(raw) {
  if (!Array.isArray(raw)) return HEADER_NAV_DEFAULT_IDS.slice();
  const seen = new Set();
  const out = [];
  for (const id of raw) {
    if (typeof id === 'string' && HEADER_NAV_ALLOWED_IDS.has(id) && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out.length ? out : HEADER_NAV_DEFAULT_IDS.slice();
}

// The Projects dropdown became a default. Header links saved before then get it once (after Labs); once someone saves
// their header links again (headerNavV2), their choice stands.
function withProjectsDefault(items) {
  if (items.includes('projects')) return items;
  const out = items.slice();
  const at = out.indexOf('labs');
  out.splice(at >= 0 ? at + 1 : Math.min(1, out.length), 0, 'projects');
  return out;
}

/** Only this logged-in account may POST /api/admin/broadcast-email */
const ADMIN_BROADCAST_ACCOUNT_EMAIL = 'calebahrens2011@gmail.com';
/** From header for those messages (must be verified in Resend / Cloudflare Email Sending). */
const ADMIN_BROADCAST_FROM_EMAIL = 'caleb@ahrenslabs.com';
const ADMIN_BROADCAST_FROM_NAME = 'Ahrens Labs';

export default {
  async fetch(request, env, executionCtx) {
    const url = new URL(request.url);
    const path = url.pathname;

    // CORS headers
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Test-Secret, X-Tether-Sync-Client, X-Classify-Sync-Client, X-Platter-Sync-Client, X-Deck-Sync-Client',
    };

    // Handle preflight requests
    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    try {
      // Route requests
      if (path === '/api/signup' && request.method === 'POST') {
        return handleSignup(request, env, corsHeaders);
      } else if (path === '/api/login' && request.method === 'POST') {
        return handleLogin(request, env, corsHeaders);
      } else if (path === '/api/logout' && request.method === 'POST') {
        return handleLogout(request, env, corsHeaders);
      } else if (path === '/api/session/handoff' && request.method === 'POST') {
        return handleSessionHandoff(request, env, corsHeaders);
      } else if (path === '/api/session/redeem' && request.method === 'POST') {
        return handleSessionRedeem(request, env, corsHeaders);
      } else if (path === '/api/sync' && request.method === 'POST') {
        return handleSync(request, env, corsHeaders);
      } else if (path === '/api/user' && request.method === 'GET') {
        return handleGetUser(request, env, corsHeaders);
      } else if (path === '/api/presence/ping' && request.method === 'POST') {
        return handlePresencePing(request, env, corsHeaders);
      } else if (path === '/api/presence/check' && request.method === 'POST') {
        return handlePresenceCheck(request, env, corsHeaders);
      } else if (path === '/api/email-preferences' && request.method === 'POST') {
        return handleEmailPreferences(request, env, corsHeaders);
      } else if (path === '/api/header-nav-preferences' && request.method === 'POST') {
        return handleHeaderNavPreferences(request, env, corsHeaders);
      } else if (path === '/api/contact' && request.method === 'POST') {
        return handleContactForm(request, env, corsHeaders);
      } else if (path === '/api/sports-digest-catalog' && request.method === 'GET') {
        return handleSportsDigestCatalog(corsHeaders);
      } else if (path === '/api/sports-digest-preferences' && request.method === 'POST') {
        return handleSportsDigestPreferences(request, env, corsHeaders);
      } else if (path === '/api/sports-digest-status' && request.method === 'GET') {
        return handleSportsDigestStatus(request, env, corsHeaders);
      } else if (path === '/api/sports-digest-send-now' && request.method === 'POST') {
        return handleSportsDigestSendNow(request, env, corsHeaders);
      } else if (path === '/api/sports-digest-force-send' && request.method === 'POST') {
        return handleSportsDigestForceSend(request, env, corsHeaders);
      } else if (path === '/api/internal/sports-digest-prepare' && request.method === 'POST') {
        return handleSportsDigestInternalPrepare(request, env);
      } else if (path === '/api/internal/sports-digest-deliver' && request.method === 'POST') {
        return handleSportsDigestInternalDeliver(request, env);
      } else if (path === '/api/resend-welcome-email' && request.method === 'POST') {
        return handleResendWelcomeEmail(request, env, corsHeaders);
      } else if (path === '/api/send-daily-challenges-now' && request.method === 'POST') {
        return handleSendDailyChallengesNow(request, env, corsHeaders);
      } else if (path === '/api/admin/broadcast-email' && request.method === 'POST') {
        return handleAdminBroadcastEmail(request, env, corsHeaders);
      } else if (path === '/api/admin/resend-welcome-bulk' && request.method === 'POST') {
        return handleAdminResendWelcomeBulk(request, env, corsHeaders);
      } else if (path === '/api/admin/list-accounts' && request.method === 'POST') {
        return handleAdminListAccounts(request, env, corsHeaders);
      } else if (path === '/api/admin/verify-user-email' && request.method === 'POST') {
        return handleAdminVerifyUserEmail(request, env, corsHeaders);
      } else if (path === '/api/admin/check-signup-email' && request.method === 'POST') {
        return handleAdminCheckSignupEmail(request, env, corsHeaders);
      } else if (path === '/api/admin/delete-user' && request.method === 'POST') {
        return handleAdminDeleteUser(request, env, corsHeaders, executionCtx);
      } else if (path === '/api/admin/send-welcome-to-user' && request.method === 'POST') {
        return handleAdminSendWelcomeToUser(request, env, corsHeaders);
      } else if (path === '/api/admin/send-custom-email-to-user' && request.method === 'POST') {
        return handleAdminSendCustomEmailToUser(request, env, corsHeaders);
      } else if (path === '/api/admin/send-email-to-group' && request.method === 'POST') {
        return handleAdminSendEmailToGroup(request, env, corsHeaders);
      } else if (path === '/api/admin/chess/load-for-user' && request.method === 'POST') {
        return handleAdminChessLoadForUser(request, env, corsHeaders);
      } else if (path === '/api/admin/board-games/load-for-user' && request.method === 'POST') {
        return handleAdminBoardGamesLoadForUser(request, env, corsHeaders);
      } else if (path === '/api/admin/send-all-test-emails' && request.method === 'POST') {
        return handleAdminSendAllTestEmails(request, env, corsHeaders);
      } else if (path === '/api/admin/send-test-email' && request.method === 'POST') {
        return handleAdminSendTestEmail(request, env, corsHeaders);
      } else if (path === '/api/change-username' && request.method === 'POST') {
        return handleChangeUsername(request, env, corsHeaders);
      } else if (path === '/api/leaderboard-row-color' && request.method === 'POST') {
        return handleLeaderboardRowColor(request, env, corsHeaders);
      } else if (path === '/api/chess/lb-flair' && request.method === 'POST') {
        return handleChessLbFlair(request, env, corsHeaders);
      } else if (path === '/api/change-password' && request.method === 'POST') {
        return handleChangePassword(request, env, corsHeaders);
      } else if (path === '/api/delete-account' && request.method === 'POST') {
        return handleDeleteAccount(request, env, corsHeaders, executionCtx);
      } else if (path === '/api/verify' && request.method === 'GET') {
        return handleVerifyEmail(request, env, corsHeaders, executionCtx);
      } else if (path === '/api/resend-verification' && request.method === 'POST') {
        return handleResendVerification(request, env, corsHeaders);
      } else if (path === '/api/forgot-password' && request.method === 'POST') {
        return handleForgotPassword(request, env, corsHeaders);
      } else if (path === '/api/reset-password' && request.method === 'POST') {
        return handleResetPassword(request, env, corsHeaders);
      } else if ((path === '/send-test' || path === '/api/send-test') && request.method === 'POST') {
        return handleSendTest(request, env, corsHeaders);
      } else if (path === '/api/test/delete-accounts-by-email' && request.method === 'POST') {
        return handleTestDeleteAccountsByEmail(request, env, corsHeaders, executionCtx);
      } else if (path === '/api/test/search-accounts' && request.method === 'POST') {
        return handleTestSearchAccounts(request, env, corsHeaders);
      } else if (path === '/api/chess/sync' && request.method === 'POST') {
        return handleChessSync(request, env, corsHeaders);
      } else if (path === '/api/chess/season-claim' && request.method === 'POST') {
        return handleChessSeasonClaim(request, env, corsHeaders);
      } else if (path === '/api/chess/season-reset' && request.method === 'POST') {
        return handleChessSeasonReset(request, env, corsHeaders);
      } else if (path === '/api/chess/load' && request.method === 'GET') {
        return handleChessLoad(request, env, corsHeaders);
      } else if (path === '/api/chess/leaderboard' && request.method === 'GET') {
        return handleChessLeaderboardGet(request, env, corsHeaders);
      } else if (path === '/api/dungeon/slots' && request.method === 'GET') {
        return handleDungeonSlots(request, env, corsHeaders);
      } else if (path === '/api/dungeon/save' && request.method === 'POST') {
        return handleDungeonSave(request, env, corsHeaders);
      } else if (path === '/api/dungeon/load' && request.method === 'POST') {
        return handleDungeonLoad(request, env, corsHeaders);
      } else if (path === '/api/dungeon/delete' && request.method === 'POST') {
        return handleDungeonDelete(request, env, corsHeaders);
      } else if (path === '/api/classify/live') {
        return handleClassifyLiveSync(request, env, corsHeaders);
      } else if (path === '/api/classify/sync-version' && request.method === 'GET') {
        return handleClassifySyncVersion(request, env, corsHeaders);
      } else if (path === '/api/classify/sync' && request.method === 'POST') {
        return handleClassifySync(request, env, corsHeaders);
      } else if (path === '/api/classify/load' && request.method === 'GET') {
        return handleClassifyLoad(request, env, corsHeaders);
      } else if (path === '/api/deck/live') {
        return handleDeckLiveSync(request, env, corsHeaders);
      } else if (path === '/api/deck/sync-version' && request.method === 'GET') {
        return handleDeckSyncVersion(request, env, corsHeaders);
      } else if (path === '/api/deck/sync' && request.method === 'POST') {
        return handleDeckSync(request, env, corsHeaders);
      } else if (path === '/api/deck/load' && request.method === 'GET') {
        return handleDeckLoad(request, env, corsHeaders);
      } else if (path === '/api/deck/share' && request.method === 'POST') {
        return handleDeckShareRequest(request, env, corsHeaders, {
          executionCtx,
          notifyShareRecipient: (notice) => sendDeckShareEmail(env, notice),
        });
      } else if (path === '/api/deck/send-copy' && request.method === 'POST') {
        return handleDeckSendCopyRequest(request, env, corsHeaders, {
          executionCtx,
          notifyCopyRecipient: (notice) => sendDeckShareEmail(env, { ...notice, kind: 'copy' }),
        });
      } else if (path === '/api/deck/admin/backfill-d1' && request.method === 'POST') {
        return handleDeckD1Backfill(request, env, corsHeaders);
      } else if (path === '/api/kyrachyng/progress/sync' && request.method === 'POST') {
        return handleKyrachyngProgressSync(request, env, corsHeaders);
      } else if (path === '/api/kyrachyng/progress/load' && request.method === 'GET') {
        return handleKyrachyngProgressLoad(request, env, corsHeaders);
      } else if (path.startsWith('/api/tether/')) {
        const tetherRes = await handleTetherRequest(request, env, corsHeaders, path, executionCtx);
        if (tetherRes) return tetherRes;
        return new Response(JSON.stringify({ error: 'Not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } else if (path.startsWith('/api/dino/')) {
        return handleDinoRequest(request, env, corsHeaders, path, {
          executionCtx,
          notifyChallenge: (notice) => sendDinoChallengeEmail(env, notice),
        });
      } else if (path.startsWith('/api/board-games/')) {
        return handleBoardGamesRequest(request, env, corsHeaders, path);
      } else if (path.startsWith('/api/oakhaven/') || path.startsWith('/api/hearthhold/')) {
        return handleHearthholdRequest(request, env, corsHeaders, path.replace(/^\/api\/hearthhold\//, '/api/oakhaven/'), {
          executionCtx,
          notifyChallenge: (notice) => sendHearthholdChallengeEmail(env, notice),
        });
      } else if (path.startsWith('/api/atlantis/')) {
        return handleAtlantisRequest(request, env, corsHeaders, path, {
          executionCtx,
          notifyChallenge: (notice) => sendLabChallengeEmail(env, notice),
        });
      } else if (path.startsWith('/api/whiteout/')) {
        const online = await handleLabOnlineRequest(request, env, corsHeaders, path, 'whiteout', {
          executionCtx,
          notifyChallenge: (notice) => sendLabChallengeEmail(env, notice),
        });
        return online || new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      } else if (path.startsWith('/api/mythvale/')) {
        const online = await handleLabOnlineRequest(request, env, corsHeaders, path, 'mythvale', {
          executionCtx,
          notifyChallenge: (notice) => sendLabChallengeEmail(env, notice),
        });
        return online || new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      } else if (path.startsWith('/api/varsity/')) {
        const online = await handleLabOnlineRequest(request, env, corsHeaders, path, 'varsity', {
          executionCtx,
          notifyChallenge: (notice) => sendLabChallengeEmail(env, notice),
        });
        return online || new Response(JSON.stringify({ error: 'Not found' }), { status: 404, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
      } else if (path.startsWith('/api/cauldron/')) {
        return handleCauldronRequest(request, env, corsHeaders, path, {
          executionCtx,
          notifyChallenge: (notice) => sendLabChallengeEmail(env, notice),
        });
      } else if (path.startsWith('/api/heroes/')) {
        return handleHeroesRequest(request, env, corsHeaders, path, {
          executionCtx,
          notifyChallenge: (notice) => sendLabChallengeEmail(env, notice),
        });
      } else if (path.startsWith('/api/masquerade/')) {
        return handleMasqueradeRequest(request, env, corsHeaders, path, {
          executionCtx,
          notifyChallenge: (notice) => sendLabChallengeEmail(env, notice),
        });
      } else if (path.startsWith('/api/fantasy/')) {
        return handleFantasyRequest(request, env, corsHeaders, path, {
          executionCtx,
          notifyInvitation: (notice) => sendFantasyInvitationEmail(env, notice),
        });
      } else if (path.startsWith('/api/platter/')) {
        const platterRes = await handlePlatterRequest(request, env, corsHeaders, path);
        if (platterRes) return platterRes;
        return new Response(JSON.stringify({ error: 'Not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } else if (path.startsWith('/api/link/')) {
        const linkRes = await handleLinkRequest(request, env, corsHeaders, path);
        if (linkRes) return linkRes;
        return new Response(JSON.stringify({ error: 'Not found' }), {
          status: 404,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      } else if (path === '/internal/link/consume-bridge' && request.method === 'GET') {
        return handleLinkConsumeBridge(request, env);
      } else if (path === '/internal/user-profile' && request.method === 'GET') {
        return handleInternalUserProfile(request, env);
      } else if (path === '/internal/grace-ahrens/send' && request.method === 'POST') {
        return handleGraceAhrensSend(request, env);
      } else if (path === '/api/debug' && request.method === 'GET') {
        // Platform-key encryption Phase 0: never dump UserAccount plaintext without auth.
        const sessionId = parseBearerToken(request.headers.get('Authorization'));
        const gate = sessionId ? await assertAdminBroadcastSession(env, sessionId) : { ok: false };
        if (!gate.ok && !testSecretOk(env, request)) {
          return new Response(JSON.stringify({ error: 'Forbidden' }), {
            status: 403,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          });
        }
        const testEmail = url.searchParams.get('email') || 'debug@test.com';
        const userId = generateUserId(testEmail);
        const userAccountId = env.USER_ACCOUNT.idFromName(userId);
        const userAccount = env.USER_ACCOUNT.get(userAccountId);

        const debugReq = new Request('http://do/debug', { method: 'GET' });
        const debugRes = await userAccount.fetch(debugReq);
        const debugData = await debugRes.json();
        const sender = String(env.SENDER_EMAIL || env.VERIFICATION_FROM_EMAIL || '').trim();



        let resendUnsuppress = null;
        if (url.searchParams.get('resendUnsuppress') === '1' && env.RESEND_API_KEY) {
          const target = normalizeEmail(url.searchParams.get('to') || '');
          if (!target) {
            resendUnsuppress = { ok: false, error: 'Missing to=' };
          } else {
            const before = await fetchResendSuppression(env.RESEND_API_KEY, target);
            const removed = await removeResendSuppression(env.RESEND_API_KEY, target);
            const after = await fetchResendSuppression(env.RESEND_API_KEY, target);
            resendUnsuppress = {
              email: target,
              before: before.ok ? before.data : null,
              beforeHttp: before.status,
              removedHttp: removed.status,
              removedOk: removed.ok,
              afterHttp: after.status,
              stillSuppressed: after.ok && after.status !== 404,
            };
          }
        }
        let resendSuppressions = null;
        if (url.searchParams.get('resendSuppressions') === '1' && env.RESEND_API_KEY) {
          const res = await fetch('https://api.resend.com/suppressions?limit=100', {
            headers: { Authorization: `Bearer ${env.RESEND_API_KEY}` },
          });
          const raw = await res.text();
          let data = null;
          try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
          resendSuppressions = { http: res.status, data };
        }
        let resendProbe = null;
        if (url.searchParams.get('resendProbe') === '1' && env.RESEND_API_KEY) {
          const probeTo = normalizeEmail(url.searchParams.get('to') || '') || 'delivered@resend.dev';
          const domains = await fetchResendDomains(env.RESEND_API_KEY);
          const beforeSuppression = await fetchResendSuppression(env.RESEND_API_KEY, probeTo);
          let sendResult = null;
          let sendError = null;
          let status = null;
          try {
            sendResult = await sendViaResend(env, {
              fromAddr: sender || 'noreply@ahrenslabs.com',
              fromName: 'Ahrens Labs',
              to: probeTo,
              subject: `[Probe] Ahrens Labs mail check ${new Date().toISOString()}`,
              html: '<p>Resend delivery probe from chess-accounts.</p>',
              text: 'Resend delivery probe from chess-accounts.',
            });
            if (sendResult?.messageId) {
              await new Promise((r) => setTimeout(r, 1500));
              status = await fetchResendEmailStatus(env.RESEND_API_KEY, sendResult.messageId);
            }
          } catch (e) {
            sendError = summarizeEmailSendError(e);
          }
          resendProbe = {
            to: probeTo,
            from: sender || null,
            domainsHttp: domains.status,
            domains: domains.data,
            suppressionBefore: beforeSuppression.ok ? beforeSuppression.data : null,
            sendResult,
            sendError,
            statusHttp: status?.status ?? null,
            status: status?.data ?? null,
          };
        }

        return new Response(JSON.stringify({
          email: testEmail,
          userId,
          emailService: {
            bindingPresent: Boolean(getCloudflareEmailBinding(env)),
            transactionalBinding: Boolean(env.EMAIL_TRANSACTIONAL),
            legacyEmailBinding: Boolean(env.EMAIL),
            resendConfigured: Boolean(env.RESEND_API_KEY),
            transactionalEmailVia: String(env.TRANSACTIONAL_EMAIL_VIA || '').trim() || 'cloudflare_then_resend',
            senderEnvConfigured: Boolean(sender),
            senderEmail: sender || null,
          },
          emailHelp: {
            signupShowsWhy: 'On failed signup mail, JSON includes emailSendError { code, message, hint }.',
            checkLogs: 'Workers → chess-accounts → Logs (grep EmailService send failed / Resend).',
            codesDoc: 'https://developers.cloudflare.com/email-service/api/send-emails/workers-api/#error-codes',
          },
          ...(resendUnsuppress ? { resendUnsuppress } : {}),
          ...(resendSuppressions ? { resendSuppressions } : {}),
          ...(resendProbe ? { resendProbe } : {}),
          ...debugData
        }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      } else {
        return new Response('Not Found', { 
          status: 404, 
          headers: corsHeaders 
        });
      }
    } catch (error) {
      console.error('Error:', error);
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  },

  scheduled(controller, env, ctx) {
    ctx.waitUntil(
      (async () => {
        await maybeAutoBackfillTetherD1(env);
        await handleScheduledCron(controller, env);
        // Digest builds run on sports-digest cron — chess-accounts scheduled CPU
        // was exceeding resources (~2s) before any mail could send.
        await processScheduledFantasyWaivers(env);
      })().catch((err) => {
        console.error('scheduled cron failed', err?.stack || err?.message || err);
      })
    );
  },
};

// Signup handler
/** Same email gates as POST /api/signup (format, disposable list, MX) plus account slot check. */
async function evaluateSignupEmailForCreate(env, emailRaw) {
  const normalizedEmail = normalizeEmail(emailRaw);
  const steps = [];

  if (!normalizedEmail) {
    steps.push({ id: 'email', ok: false, message: 'Missing required fields' });
    return {
      ok: false,
      normalizedEmail: '',
      userId: '',
      accountExists: false,
      steps,
      signupError: 'Missing required fields',
    };
  }

  steps.push({ id: 'email', ok: true, normalizedEmail });

  if (!isLikelyRealEmail(normalizedEmail)) {
    const domain = normalizedEmail.slice(normalizedEmail.indexOf('@') + 1);
    steps.push({
      id: 'real_email',
      ok: false,
      message: 'Please use a real email address',
      disposableDomain: DISPOSABLE_EMAIL_DOMAINS.has(domain),
    });
    return {
      ok: false,
      normalizedEmail,
      userId: generateUserId(normalizedEmail),
      accountExists: false,
      steps,
      signupError: 'Please use a real email address',
    };
  }

  steps.push({ id: 'real_email', ok: true });

  const signupDomain = normalizedEmail.slice(normalizedEmail.indexOf('@') + 1);
  const domainOk = await verifySignupEmailDomain(signupDomain);
  if (!domainOk) {
    const mxMessage =
      'That email domain is not set up to receive mail (no working mail servers / MX records). Use a real inbox (Gmail, iCloud, Outlook, your school/work, etc.).';
    steps.push({ id: 'mx', ok: false, message: mxMessage, domain: signupDomain });
    return {
      ok: false,
      normalizedEmail,
      userId: generateUserId(normalizedEmail),
      accountExists: false,
      steps,
      signupError: mxMessage,
    };
  }

  steps.push({ id: 'mx', ok: true, domain: signupDomain });

  const userId = generateUserId(normalizedEmail);
  const userAccount = env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(userId));
  let accountExists = false;
  let accountUsername = '';
  let accountEmailVerified = null;
  let legacyEmailNotOnFile = false;
  try {
    const dataRes = await userAccount.fetch(new Request('http://do/getData', { method: 'GET' }));
    const row = await dataRes.json();
    if (userAccountProfileExists(row)) {
      accountExists = true;
      accountUsername = row.username != null ? String(row.username) : '';
      const storedEmail = row.email != null ? normalizeEmail(String(row.email)) : '';
      legacyEmailNotOnFile = !storedEmail;
      if (row.emailVerified === true) accountEmailVerified = true;
      else if (row.emailVerified === false) accountEmailVerified = false;
      else if (legacyEmailNotOnFile) accountEmailVerified = null;
    }
  } catch {
    accountExists = false;
  }

  if (accountExists) {
    // Pending (never confirmed) signups do not count as real accounts — allow replace.
    if (accountEmailVerified === false) {
      steps.push({
        id: 'account_slot',
        ok: true,
        reclaimUnverified: true,
        userId,
        username: accountUsername,
        message: 'Unconfirmed signup can be replaced',
      });
      return {
        ok: true,
        normalizedEmail,
        userId,
        accountExists: true,
        accountUsername,
        accountEmailVerified: false,
        reclaimUnverified: true,
        legacyEmailNotOnFile: false,
        steps,
        signupError: null,
      };
    }

    steps.push({
      id: 'account_slot',
      ok: false,
      message: legacyEmailNotOnFile
        ? 'User already exists (legacy account — email not saved on profile yet)'
        : 'User already exists',
      userId,
      username: accountUsername,
      emailVerified: accountEmailVerified,
      legacyEmailNotOnFile,
    });
    return {
      ok: false,
      normalizedEmail,
      userId,
      accountExists: true,
      accountUsername,
      accountEmailVerified,
      legacyEmailNotOnFile,
      steps,
      signupError: 'User already exists',
    };
  }

  steps.push({ id: 'account_slot', ok: true, userId, message: 'No account for this email yet' });

  return {
    ok: true,
    normalizedEmail,
    userId,
    accountExists: false,
    steps,
    signupError: null,
  };
}

/**
 * Remove a never-confirmed signup so the email/username slot can be reused.
 * Confirmed or legacy accounts are left alone.
 */
async function clearUnverifiedSignupAccount(env, userId) {
  if (!userId) return { cleared: false };
  const stub = env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(userId));
  let row = null;
  try {
    const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
    row = await dataRes.json();
  } catch {
    return { cleared: false };
  }
  if (!userAccountProfileExists(row)) return { cleared: false };
  if (row.emailVerified !== false) {
    return { cleared: false, blocked: true, reason: 'confirmed_or_legacy' };
  }

  const usernameForRelease = normalizeUsernameForIndex(row.username);
  const delRes = await stub.fetch(
    new Request('http://do/adminForceDeleteAccount', { method: 'POST', body: '{}' })
  );
  let result = null;
  try {
    result = await delRes.json();
  } catch {
    result = null;
  }
  if (!result?.success) {
    return { cleared: false, error: result?.error || 'Could not clear pending account' };
  }
  await purgeAccountSideEffects(env, userId, usernameForRelease);
  return { cleared: true, username: usernameForRelease || '' };
}

/** Reserve a username; if held only by an unconfirmed account, clear that pending signup and retry. */
async function reserveUsernameForSignup(env, usernameRegistry, normalizedUsername, userId) {
  const reserveUsernameReq = new Request('http://do/reserve', {
    method: 'POST',
    body: JSON.stringify({ username: normalizedUsername, userId }),
  });
  let reserveUsernameRes = await usernameRegistry.fetch(reserveUsernameReq);
  let reserveUsernameData = null;
  try {
    reserveUsernameData = await reserveUsernameRes.json();
  } catch {
    reserveUsernameData = null;
  }
  if (reserveUsernameRes.ok && reserveUsernameData?.success) {
    return { ok: true };
  }

  const resolveRes = await usernameRegistry.fetch(
    new Request('http://do/resolve', {
      method: 'POST',
      body: JSON.stringify({ username: normalizedUsername }),
    })
  );
  let resolveData = null;
  try {
    resolveData = await resolveRes.json();
  } catch {
    resolveData = null;
  }
  const ownerId = resolveData?.userId ? String(resolveData.userId) : '';
  if (ownerId && ownerId !== String(userId)) {
    const cleared = await clearUnverifiedSignupAccount(env, ownerId);
    if (cleared.cleared) {
      reserveUsernameRes = await usernameRegistry.fetch(reserveUsernameReq);
      try {
        reserveUsernameData = await reserveUsernameRes.json();
      } catch {
        reserveUsernameData = null;
      }
      if (reserveUsernameRes.ok && reserveUsernameData?.success) {
        return { ok: true, clearedPendingOwner: ownerId };
      }
    }
  }

  return {
    ok: false,
    status: reserveUsernameRes.status === 409 ? 409 : 400,
    error: reserveUsernameData?.error || 'Username is already taken',
  };
}

async function handleSignup(request, env, corsHeaders) {
  const { email, password, username } = await request.json();
  const normalizedEmail = normalizeEmail(email);
  const normalizedUsername = normalizeUsernameForIndex(username);

  if (!normalizedEmail || !password || !username || !normalizedUsername) {
    return new Response(JSON.stringify({ error: 'Missing required fields' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const emailEval = await evaluateSignupEmailForCreate(env, normalizedEmail);
  if (!emailEval.ok) {
    return new Response(JSON.stringify({ error: emailEval.signupError || 'Invalid email' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userId = emailEval.userId;
  console.log('Signup - email:', normalizedEmail, 'userId:', userId);

  // Replace a previous unconfirmed signup for this email so retry is allowed.
  if (emailEval.reclaimUnverified) {
    const cleared = await clearUnverifiedSignupAccount(env, userId);
    if (cleared.blocked) {
      return new Response(JSON.stringify({ error: 'User already exists' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    if (cleared.error) {
      return new Response(JSON.stringify({ error: cleared.error }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    console.log('Signup - cleared unconfirmed account for reclaim', userId);
  }

  // Reserve username globally (case-insensitive) before creating the user.
  const usernameRegistryId = env.USERNAME_REGISTRY.idFromName('global');
  const usernameRegistry = env.USERNAME_REGISTRY.get(usernameRegistryId);
  const reserved = await reserveUsernameForSignup(env, usernameRegistry, normalizedUsername, userId);
  if (!reserved.ok) {
    return new Response(JSON.stringify({ error: reserved.error || 'Username is already taken' }), {
      status: reserved.status || 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);

  // Create user via DO fetch
  let result = null;
  try {
    const createReq = new Request('http://do/create', {
      method: 'POST',
      body: JSON.stringify({ email: normalizedEmail, password, username })
    });
    const createRes = await userAccount.fetch(createReq);
    result = await createRes.json();
  } catch (error) {
    const releaseUsernameReq = new Request('http://do/release', {
      method: 'POST',
      body: JSON.stringify({ username: normalizedUsername, userId }),
    });
    await usernameRegistry.fetch(releaseUsernameReq);
    throw error;
  }

  if (!result?.success) {
    const releaseUsernameReq = new Request('http://do/release', {
      method: 'POST',
      body: JSON.stringify({ username: normalizedUsername, userId }),
    });
    await usernameRegistry.fetch(releaseUsernameReq);
    return new Response(JSON.stringify({ error: result?.error || 'Signup failed' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  // Generate verification token
  const verificationToken = generateVerificationToken();
  
  // Store verification token in user account
  const setTokenReq = new Request('http://do/setVerificationToken', {
    method: 'POST',
    body: JSON.stringify({ token: verificationToken })
  });
  await userAccount.fetch(setTokenReq);

  let verificationEmailSent = false;
  let emailSendError = null;
  try {
    await sendVerificationEmail(env, normalizedEmail, username, verificationToken);
    verificationEmailSent = true;
  } catch (error) {
    emailSendError = summarizeEmailSendError(error);
    console.error(
      'Failed to send verification email:',
      emailSendError.code,
      emailSendError.message,
      emailSendError.hint || ''
    );
  }

  if (!verificationEmailSent) {
    const delReq = new Request('http://do/deleteAccount', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    });
    await userAccount.fetch(delReq);
    const releaseUsernameReq = new Request('http://do/release', {
      method: 'POST',
      body: JSON.stringify({ username: normalizedUsername, userId }),
    });
    await usernameRegistry.fetch(releaseUsernameReq);
    const clientMsg =
      emailSendError?.hint ||
      emailSendError?.message ||
      'We could not send a confirmation email to that address. Check for typos or try another inbox.';
    return new Response(JSON.stringify({ error: clientMsg, emailSendError }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(
    JSON.stringify({
      success: true,
      needsEmailVerification: true,
      userId,
      username,
      email: normalizedEmail,
      message:
        'Check your email and open the confirmation link to finish setting up your account. You can sign in only after you confirm.',
    }),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
}

// Change password handler
async function handleChangePassword(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const { currentPassword, newPassword } = await request.json();
  if (!currentPassword || !newPassword) {
    return new Response(JSON.stringify({ error: 'Missing required fields' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (String(newPassword).length < 6) {
    return new Response(JSON.stringify({ error: 'Password must be at least 6 characters' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);

  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userId = userResult.userId;
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);

  const changeReq = new Request('http://do/changePassword', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ currentPassword, newPassword })
  });
  const changeRes = await userAccount.fetch(changeReq);
  const result = await changeRes.json();

  if (!result.success) {
    return new Response(JSON.stringify({ error: result.error || 'Change password failed' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function handleResendWelcomeEmail(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userAccountId = env.USER_ACCOUNT.idFromName(userResult.userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  const getDataReq = new Request('http://do/getData', { method: 'GET' });
  const dataRes = await userAccount.fetch(getDataReq);
  const row = await dataRes.json();

  if (!row || typeof row !== 'object') {
    return new Response(JSON.stringify({ error: 'Account not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const email = normalizeEmail(row.email || '');
  const username = row.username || 'there';
  if (!email || !isLikelyRealEmail(email)) {
    return new Response(JSON.stringify({ error: 'No valid email on file' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    await sendWelcomeGuideEmail(env, email, username);
  } catch (err) {
    const w = summarizeEmailSendError(err);
    console.error('Resend welcome email failed:', w.code, w.message, w.hint || '');
    const clientMsg = w.hint || w.message || 'Could not send email.';
    return new Response(JSON.stringify({ success: false, error: clientMsg }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(
    JSON.stringify({ success: true, message: 'Check your inbox for your info email.' }),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
}

async function handleSendDailyChallengesNow(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userId = userResult.userId;

  if (env.DAILY_DIGEST_KV) {
    const cooldownKey = `instant-digest:${userId}`;
    const hit = await env.DAILY_DIGEST_KV.get(cooldownKey);
    if (hit) {
      return new Response(
        JSON.stringify({
          error: 'Please wait a couple of minutes before requesting another send.',
        }),
        {
          status: 429,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }
  }

  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  const getDataReq = new Request('http://do/getData', { method: 'GET' });
  const dataRes = await userAccount.fetch(getDataReq);
  const row = await dataRes.json();

  if (!row || typeof row !== 'object') {
    return new Response(JSON.stringify({ error: 'Account not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const email = normalizeEmail(row.email || '');
  const username = row.username || 'there';
  if (!email || !isLikelyRealEmail(email)) {
    return new Response(JSON.stringify({ error: 'No valid email on file' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (row.emailVerified === false) {
    return new Response(
      JSON.stringify({
        error:
          'Confirm your email address first (link in your signup email). Then you can request challenge emails here.',
      }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  const now = new Date();
  const digestDateStr = utcDateString(now);
  const ids = getDailyChallengeIdsForUtcDate(digestDateStr);
  const digestOn = !!(row.emailPreferences && row.emailPreferences.dailyChallengeEmails === true);

  try {
    if (digestOn) {
      const result = await sendDailyDigestOncePerDay(env, {
        userId,
        email,
        username,
        challengeIds: ids,
        digestYmd: digestDateStr,
        instant: true,
      });
      if (!result.sent && result.reason === 'already_today') {
        return new Response(
          JSON.stringify({
            success: true,
            alreadySent: true,
            message: 'Today’s daily challenges were already emailed to you.',
          }),
          {
            status: 200,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' },
          }
        );
      }
      if (!result.sent) {
        return new Response(JSON.stringify({ success: false, error: 'Email could not be sent.' }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    } else {
      const result = await sendDailyDigestOncePerDay(env, {
        userId,
        email,
        username,
        challengeIds: ids,
        digestYmd: digestDateStr,
        instant: true,
      });
      if (!result.sent && result.reason !== 'already_today') {
        return new Response(JSON.stringify({ success: false, error: 'Email could not be sent.' }), {
          status: 502,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }
    if (env.DAILY_DIGEST_KV) {
      await env.DAILY_DIGEST_KV.put(`instant-digest:${userId}`, '1', { expirationTtl: 120 });
    }
  } catch (err) {
    const w = summarizeEmailSendError(err);
    console.error('Send daily challenges now failed:', w.code, w.message, w.hint || '');
    return new Response(
      JSON.stringify({
        success: false,
        error: w.hint || w.message || 'Email could not be sent. Try again later.',
      }),
      {
        status: 502,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  return new Response(
    JSON.stringify({
      success: true,
      message: 'Check your inbox for today’s TrifangX daily challenges.',
    }),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
}

async function handleChangeUsername(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const { newUsername, password } = body;
  if (!password || typeof password !== 'string') {
    return new Response(JSON.stringify({ error: 'Password is required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (newUsername == null || String(newUsername).trim() === '') {
    return new Response(JSON.stringify({ error: 'New username is required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userId = userResult.userId;
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);

  const changeReq = new Request('http://do/changeUsername', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ newUsername: String(newUsername).trim(), password }),
  });
  const changeRes = await userAccount.fetch(changeReq);
  const result = await changeRes.json();

  if (!result.success) {
    return new Response(JSON.stringify({ error: result.error || 'Could not change username' }), {
      status: changeRes.status === 409 ? 409 : 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (env.DAILY_DIGEST_KV) {
    try {
      const key = `sub:${userId}`;
      const prev = await env.DAILY_DIGEST_KV.get(key, 'json');
      if (prev && typeof prev === 'object' && typeof prev.email === 'string') {
        await env.DAILY_DIGEST_KV.put(
          key,
          JSON.stringify({
            ...prev,
            username: result.username || String(newUsername).trim(),
          })
        );
      }
    } catch (e) {
      console.error('digest KV username refresh failed:', e?.message || e);
    }
  }

  return new Response(JSON.stringify({ success: true, username: result.username }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function handleLeaderboardRowColor(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userId = userResult.userId;
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);

  const doReq = new Request('http://do/setLeaderboardRowColor', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const doRes = await userAccount.fetch(doReq);
  const result = await doRes.json();

  if (!result.success) {
    return new Response(JSON.stringify({ error: result.error || 'Could not save color' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(
    JSON.stringify({
      success: true,
      leaderboardRowColor: result.leaderboardRowColor ?? null,
    }),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
}

/** Set equipped leaderboard flair (prefix/suffix/title/frame) from unlocked season rewards only. */
async function handleChessLbFlair(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ success: false, error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();
  if (!userResult.userId) {
    return new Response(JSON.stringify({ success: false, error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  let body = {};
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ success: false, error: 'Invalid JSON' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const userId = userResult.userId;
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  const doReq = new Request('http://do/setChessLbFlair', {
    method: 'POST',
    body: JSON.stringify(body && typeof body === 'object' ? body : {}),
  });
  const doRes = await userAccount.fetch(doReq);
  const result = await doRes.json();
  const ok = Boolean(result?.success);
  return new Response(JSON.stringify(result), {
    status: ok ? 200 : 400,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Delete account (requires session + current password; destroys session)
async function handleDeleteAccount(request, env, corsHeaders, executionCtx) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const { password } = body;
  if (!password || typeof password !== 'string') {
    return new Response(JSON.stringify({ error: 'Password is required to delete your account' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);

  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userAccountId = env.USER_ACCOUNT.idFromName(userResult.userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  const userDataReq = new Request('http://do/getData', { method: 'GET' });
  const userDataRes = await userAccount.fetch(userDataReq);
  const userData = await userDataRes.json();
  const usernameForRelease = normalizeUsernameForIndex(userData?.username);
  const emailForDeletionNotice = normalizeEmail(userData?.email || '');
  const displayNameForDeletionNotice = userData?.username || 'there';

  const delReq = new Request('http://do/deleteAccount', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ password }),
  });
  const delRes = await userAccount.fetch(delReq);
  const result = await delRes.json();

  if (!result.success) {
    return new Response(JSON.stringify({ error: result.error || 'Could not delete account' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  await purgeAccountSideEffects(env, userResult.userId, usernameForRelease);

  const notifyDeleted = () =>
    sendAccountDeletedEmail(env, emailForDeletionNotice, displayNameForDeletionNotice).catch((err) => {
      const w = summarizeEmailSendError(err);
      console.error('Account deleted email failed:', w.code, w.message, w.hint || '');
    });
  if (emailForDeletionNotice && executionCtx && typeof executionCtx.waitUntil === 'function') {
    executionCtx.waitUntil(notifyDeleted());
  } else if (emailForDeletionNotice) {
    await notifyDeleted();
  }

  const destroyReq = new Request('http://do/destroy', { method: 'POST' });
  await session.fetch(destroyReq);

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function purgeAccountSideEffects(env, userId, usernameForRelease) {
  if (env.DAILY_DIGEST_KV) {
    try {
      await env.DAILY_DIGEST_KV.delete(`sub:${userId}`);
    } catch (e) {
      console.error('delete digest KV key failed', e?.message || e);
    }
  }

  if (env.SPORTS_DIGEST_KV) {
    try {
      await env.SPORTS_DIGEST_KV.delete(`sub:${userId}`);
    } catch (e) {
      console.error('delete sports digest KV key failed', e?.message || e);
    }
  }

  if (env.CHESS_LEADERBOARD_KV) {
    try {
      await removeChessLeaderboardUser(env.CHESS_LEADERBOARD_KV, userId);
    } catch (e) {
      console.error('delete chess leaderboard KV failed', e?.message || e);
    }
  }

  if (usernameForRelease) {
    const usernameRegistryId = env.USERNAME_REGISTRY.idFromName('global');
    const usernameRegistry = env.USERNAME_REGISTRY.get(usernameRegistryId);
    const releaseUsernameReq = new Request('http://do/release', {
      method: 'POST',
      body: JSON.stringify({ username: usernameForRelease, userId }),
    });
    await usernameRegistry.fetch(releaseUsernameReq);
  }
}

function testSecretOk(env, request) {
  const provided = request.headers.get('X-Test-Secret') || '';
  for (const key of [env.ACCOUNT_DELETE_SECRET, env.TEST_SECRET]) {
    if (typeof key === 'string' && key && timingSafeEqualStrings(provided, key)) return true;
  }
  return false;
}

async function forceDeleteUserRecord(env, resolved, executionCtx, { sendEmail = false } = {}) {
  const stub = userAccountStubFromUserId(env, resolved.userId);
  if (!stub) {
    return { success: false, error: 'Account not found' };
  }
  const userAccount = stub;
  const userDataReq = new Request('http://do/getData', { method: 'GET' });
  const userDataRes = await userAccount.fetch(userDataReq);
  const userData = await userDataRes.json();
  const usernameForRelease = normalizeUsernameForIndex(userData?.username);
  const emailForDeletionNotice = normalizeEmail(userData?.email || resolved.email || '');
  const displayNameForDeletionNotice = userData?.username || resolved.username || 'there';

  const delRes = await userAccount.fetch(
    new Request('http://do/adminForceDeleteAccount', { method: 'POST', body: '{}' })
  );
  const result = await delRes.json();
  if (!result.success) {
    return { success: false, error: result.error || 'Could not delete account' };
  }

  await purgeAccountSideEffects(env, resolved.userId, usernameForRelease);

  if (sendEmail && emailForDeletionNotice) {
    const notifyDeleted = () =>
      sendAccountDeletedEmail(env, emailForDeletionNotice, displayNameForDeletionNotice).catch((err) => {
        const w = summarizeEmailSendError(err);
        console.error('Account deleted email failed:', w.code, w.message, w.hint || '');
      });
    if (executionCtx && typeof executionCtx.waitUntil === 'function') {
      executionCtx.waitUntil(notifyDeleted());
    } else {
      await notifyDeleted();
    }
  }

  return {
    success: true,
    userId: resolved.userId,
    email: emailForDeletionNotice,
    username: displayNameForDeletionNotice,
  };
}

async function findAccountsMatchingUsernames(env, wantedUsernames) {
  const targets = new Set(wantedUsernames.map((u) => normalizeUsernameForIndex(u)).filter(Boolean));
  if (!targets.size) return [];

  const { stubs } = await enumerateAllUserAccountStubsForLeaderboard(env);
  const matches = [];
  const seenUserIds = new Set();
  const batch = 10;

  for (let i = 0; i < stubs.length; i += batch) {
    const slice = stubs.slice(i, i + batch);
    const rows = await Promise.all(
      slice.map(async (stubOrEntry) => {
        const stub = unwrapUserAccountStub(stubOrEntry);
        try {
          const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
          const row = await dataRes.json();
          const stubUserId = userAccountStubIdString(stubOrEntry);
          return { row, stubUserId };
        } catch {
          return { row: null, stubUserId: userAccountStubIdString(stubOrEntry) };
        }
      })
    );

    for (const { row, stubUserId } of rows) {
      if (!row || typeof row !== 'object') continue;
      const userId = row.userId != null ? String(row.userId).trim() : stubUserId;
      if (!userId || seenUserIds.has(userId)) continue;

      const un = normalizeUsernameForIndex(row.username);
      const emailNorm = normalizeEmail(row.email || '');
      const emailLocal = emailNorm.includes('@') ? emailNorm.split('@')[0] : emailNorm;
      const emailLocalNorm = normalizeUsernameForIndex(emailLocal);

      let matchedUsername = '';
      if (un && targets.has(un)) matchedUsername = String(row.username || un);
      else if (emailLocalNorm && targets.has(emailLocalNorm)) matchedUsername = String(row.username || emailLocal);

      if (!matchedUsername) continue;

      seenUserIds.add(userId);
      matches.push({
        ok: true,
        userId,
        email: emailNorm,
        username: row.username != null ? String(row.username) : matchedUsername,
        matchedUsername,
      });
    }
  }

  return matches;
}

/** TEST_SECRET: delete one or more accounts by email without password. Body: { "emails": ["a@b.com"], "sendEmail": false } */
async function handleTestDeleteAccountsByEmail(request, env, corsHeaders, executionCtx) {
  if (!testSecretOk(env, request)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const emails = Array.isArray(body.emails)
    ? body.emails
        .filter((e) => typeof e === 'string')
        .map((e) => normalizeEmail(e))
        .filter(Boolean)
    : [];
  const usernames = Array.isArray(body.usernames)
    ? body.usernames.filter((u) => typeof u === 'string').map((u) => String(u).trim()).filter(Boolean)
    : [];
  const userIds = Array.isArray(body.userIds)
    ? body.userIds.filter((u) => typeof u === 'string').map((u) => String(u).trim()).filter(Boolean)
    : [];
  if (!emails.length && !usernames.length && !userIds.length) {
    return new Response(
      JSON.stringify({
        error: 'Send { "emails": ["you@example.com"] }, { "usernames": ["name"] }, and/or { "userIds": ["..."] }',
      }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  const sendEmail = body.sendEmail === true;
  const results = [];
  const unresolvedUsernames = [];

  for (const userId of userIds) {
    const resolved = await resolveAdminUserTarget(env, { userId });
    if (!resolved.ok) {
      results.push({ userId, success: false, error: resolved.error });
      continue;
    }
    const del = await forceDeleteUserRecord(env, resolved, executionCtx, { sendEmail });
    results.push({ userId, ...del });
  }

  for (const email of emails) {
    const resolved = await resolveAdminUserTarget(env, { email });
    if (!resolved.ok) {
      results.push({ email, success: false, error: resolved.error });
      continue;
    }
    const del = await forceDeleteUserRecord(env, resolved, executionCtx, { sendEmail });
    results.push({ email, ...del });
  }

  for (const username of usernames) {
    const resolved = await resolveAdminUserTarget(env, { username });
    if (!resolved.ok) {
      unresolvedUsernames.push(username);
      continue;
    }
    const del = await forceDeleteUserRecord(env, resolved, executionCtx, { sendEmail });
    results.push({ username, ...del });
  }

  if (unresolvedUsernames.length) {
    const scanMatches = await findAccountsMatchingUsernames(env, unresolvedUsernames);
    const matchedKeys = new Set(scanMatches.map((m) => normalizeUsernameForIndex(m.matchedUsername)));
    for (const username of unresolvedUsernames) {
      const key = normalizeUsernameForIndex(username);
      const hit = scanMatches.find(
        (m) =>
          normalizeUsernameForIndex(m.matchedUsername) === key ||
          normalizeUsernameForIndex(m.username) === key
      );
      if (!hit) {
        results.push({ username, success: false, error: 'Account not found' });
        continue;
      }
      const del = await forceDeleteUserRecord(env, hit, executionCtx, { sendEmail });
      results.push({ username, ...del });
      matchedKeys.delete(key);
    }
  }

  return new Response(JSON.stringify({ success: true, results }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** TEST_SECRET: search accounts by substring in username or email. Body: { "query": "matthew" } */
async function handleTestSearchAccounts(request, env, corsHeaders) {
  if (!testSecretOk(env, request)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const query = body.query != null ? String(body.query).trim().toLowerCase() : '';
  if (!query) {
    return new Response(JSON.stringify({ error: 'Send { "query": "matthew" }' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const { stubs } = await enumerateAllUserAccountStubsForLeaderboard(env);
  const matches = [];
  const batch = 10;

  for (let i = 0; i < stubs.length; i += batch) {
    const slice = stubs.slice(i, i + batch);
    const rows = await Promise.all(
      slice.map(async (stubOrEntry) => {
        const stub = unwrapUserAccountStub(stubOrEntry);
        try {
          const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
          const row = await dataRes.json();
          return { row, stubUserId: userAccountStubIdString(stubOrEntry) };
        } catch {
          return { row: null, stubUserId: userAccountStubIdString(stubOrEntry) };
        }
      })
    );

    for (const { row, stubUserId } of rows) {
      if (!row || typeof row !== 'object') continue;
      const userId = row.userId != null ? String(row.userId).trim() : stubUserId;
      const username = row.username != null ? String(row.username) : '';
      const email = normalizeEmail(row.email || '');
      const hay = `${username} ${email} ${userId}`.toLowerCase();
      if (!hay.includes(query)) continue;
      matches.push({ userId, username, email });
    }
  }

  return new Response(JSON.stringify({ success: true, query, count: matches.length, matches }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Backfill USERNAME_REGISTRY for accounts created before registry existed (idempotent reserve). */
async function ensureUsernameRegistryEntry(env, userId, usernameDisplay) {
  if (!userId || usernameDisplay == null) return;
  const key = normalizeUsernameForIndex(String(usernameDisplay));
  if (!key) return;
  try {
    const usernameRegistryId = env.USERNAME_REGISTRY.idFromName('global');
    const usernameRegistry = env.USERNAME_REGISTRY.get(usernameRegistryId);
    const reserveReq = new Request('http://do/reserve', {
      method: 'POST',
      body: JSON.stringify({ username: key, userId }),
    });
    await usernameRegistry.fetch(reserveReq);
  } catch (e) {
    console.error('ensureUsernameRegistryEntry', e);
  }
}

// Login handler — username (registry) or email (same userId as signup); then password check.
async function handleLogin(request, env, corsHeaders) {
  let body;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const { password, username: loginIdentifier } = body;
  const raw = typeof loginIdentifier === 'string' ? loginIdentifier.trim() : '';

  if (!raw || password == null || typeof password !== 'string' || password === '') {
    return new Response(JSON.stringify({ error: 'Missing username or password' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let userId = null;
  let normalizedUsernameKey = '';

  const emailNorm = normalizeEmail(raw);
  const useEmailLogin = looksLikeEmailForLogin(raw);

  if (useEmailLogin) {
    userId = generateUserId(emailNorm);
  } else {
    normalizedUsernameKey = normalizeUsernameForIndex(raw);
    if (!normalizedUsernameKey) {
      return new Response(JSON.stringify({ error: 'Missing username or password' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    const usernameRegistryId = env.USERNAME_REGISTRY.idFromName('global');
    const usernameRegistry = env.USERNAME_REGISTRY.get(usernameRegistryId);
    const resolveReq = new Request('http://do/resolve', {
      method: 'POST',
      body: JSON.stringify({ username: normalizedUsernameKey }),
    });
    const resolveRes = await usernameRegistry.fetch(resolveReq);
    let resolveData = null;
    try {
      resolveData = await resolveRes.json();
    } catch {
      resolveData = null;
    }
    userId = resolveData?.userId;
    if (!resolveRes.ok || !userId) {
      return new Response(
        JSON.stringify({
          error:
            'No account found for this username. Older accounts may not be in the username directory yet — sign in with your email address once; after that, username sign-in will work.',
          code: 'USERNAME_NOT_IN_REGISTRY',
        }),
        {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }
  }

  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);

  const getDataPreAuth = new Request('http://do/getData', { method: 'GET' });
  const preDataRes = await userAccount.fetch(getDataPreAuth);
  const preUserData = await preDataRes.json();
  if (preUserData == null || typeof preUserData !== 'object') {
    return new Response(JSON.stringify({ error: 'Invalid credentials' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (useEmailLogin) {
    const storedEmail = normalizeEmail(preUserData.email);
    if (!storedEmail || storedEmail !== emailNorm) {
      return new Response(JSON.stringify({ error: 'Invalid credentials' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  } else {
    // Registry already mapped this username to userId. Only enforce match when a username
    // is stored (legacy accounts may have omitted it; password still proves identity).
    const storedName = preUserData.username;
    if (storedName != null && String(storedName).trim() !== '') {
      if (normalizedUsernameKey !== normalizeLoginUsername(storedName)) {
        return new Response(JSON.stringify({ error: 'Invalid credentials' }), {
          status: 401,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
    }
  }

  const authReq = new Request('http://do/authenticate', {
    method: 'POST',
    body: JSON.stringify({ password })
  });
  
  const authRes = await userAccount.fetch(authReq);
  const result = await authRes.json();
  
  if (!result.success) {
    return new Response(JSON.stringify({ error: 'Invalid credentials' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (preUserData.emailVerified === false) {
    const pendingEmail = normalizeEmail(preUserData.email || '');
    return new Response(
      JSON.stringify({
        error:
          'Confirm your email first — open the link we sent when you signed up. Then you can sign in here.',
        code: 'EMAIL_NOT_VERIFIED',
        email: pendingEmail || undefined,
        canResendVerification: true,
      }),
      {
        status: 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  if (preUserData.username && String(preUserData.username).trim() !== '') {
    await ensureUsernameRegistryEntry(env, userId, preUserData.username);
  }

  // Create session
  const sessionId = generateSessionId();
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  
  const sessionReq = new Request('http://do/create', {
    method: 'POST',
    body: JSON.stringify({ userId })
  });
  await session.fetch(sessionReq);

  return new Response(JSON.stringify({ 
    success: true, 
    sessionId,
    userId,
    username: preUserData?.username || normalizedUsernameKey || 'Player',
    email: preUserData?.email || null
  }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Logout handler
async function handleLogout(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  
  const destroyReq = new Request('http://do/destroy', {
    method: 'POST'
  });
  await session.fetch(destroyReq);

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Sync handler
async function handleSync(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  
  const getUserReq = new Request('http://do/getUserId', {
    method: 'GET'
  });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();
  
  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  
  const userId = userResult.userId;
  const userData = await request.json();
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  
  const updateReq = new Request('http://do/updateData', {
    method: 'POST',
    body: JSON.stringify(userData)
  });
  await userAccount.fetch(updateReq);

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Chess sync handler - saves all chess data to cloud
async function handleChessSync(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();
  
  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  
  const userId = userResult.userId;
  const chessData = await request.json();
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  
  const updateReq = new Request('http://do/updateChessData', {
    method: 'POST',
    body: JSON.stringify(chessData)
  });
  await userAccount.fetch(updateReq);

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Claim one season-track step (same rewards as in-game); validates achievements server-side. */
async function handleChessSeasonClaim(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ success: false, error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);

  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ success: false, error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ success: false, error: 'Invalid JSON' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const adminPreviewClaim = !!(body && body.adminPreviewClaim);
  const adminPreviewReset = !!(body && body.adminPreviewReset);
  if (adminPreviewClaim || adminPreviewReset) {
    const gate = await assertAdminBroadcastSession(env, sessionId);
    if (!gate.ok) {
      return new Response(JSON.stringify({ success: false, error: gate.error || 'Forbidden' }), {
        status: gate.status || 403,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const previewSid = String(body.previewSeasonId || '').trim();
    if (!isValidAdminPreviewSeasonId(previewSid)) {
      return new Response(JSON.stringify({ success: false, error: 'Invalid or closed preview season' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  } else if (body && typeof body === 'object') {
    delete body.adminPreviewClaim;
    delete body.adminPreviewReset;
    delete body.previewSeasonId;
  }

  const userId = userResult.userId;
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);

  const claimReq = new Request('http://do/claimSeasonStep', {
    method: 'POST',
    body: JSON.stringify(body && typeof body === 'object' ? body : {}),
  });
  const claimRes = await userAccount.fetch(claimReq);
  const result = await claimRes.json();
  const ok = Boolean(result?.success);
  return new Response(JSON.stringify(result), {
    status: ok ? 200 : 400,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Reset current UTC month season track (progress + this month’s track rewards only). */
async function handleChessSeasonReset(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ success: false, error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();
  if (!userResult.userId) {
    return new Response(JSON.stringify({ success: false, error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const userId = userResult.userId;
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  const resetReq = new Request('http://do/resetSeasonTrack', { method: 'POST', body: '{}' });
  const resetRes = await userAccount.fetch(resetReq);
  const result = await resetRes.json();
  const ok = Boolean(result?.success);
  return new Response(JSON.stringify(result), {
    status: ok ? 200 : 400,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Chess load handler - loads all chess data from cloud
async function handleChessLoad(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();
  
  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  
  const userId = userResult.userId;
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  
  const getDataReq = new Request('http://do/getChessData', { method: 'GET' });
  const dataRes = await userAccount.fetch(getDataReq);
  const chessData = await dataRes.json();

  return new Response(JSON.stringify(chessData), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Dungeon slots handler - get all save slots
async function handleDungeonSlots(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();
  
  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  
  const userId = userResult.userId;
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  
  const getSlotsReq = new Request('http://do/getDungeonSlots', { method: 'GET' });
  const slotsRes = await userAccount.fetch(getSlotsReq);
  const slotsData = await slotsRes.json();

  return new Response(JSON.stringify(slotsData), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Dungeon save handler - save to specific slot
async function handleDungeonSave(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();
  
  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  
  const userId = userResult.userId;
  const { slot, data, name } = await request.json();
  
  if (!slot || !['slot1', 'slot2', 'slot3'].includes(slot)) {
    return new Response(JSON.stringify({ error: 'Invalid slot' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  
  const saveReq = new Request('http://do/saveDungeonSlot', {
    method: 'POST',
    body: JSON.stringify({ slot, data, name })
  });
  await userAccount.fetch(saveReq);

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Dungeon load handler - load from specific slot
async function handleDungeonLoad(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();
  
  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  
  const userId = userResult.userId;
  const { slot } = await request.json();
  
  if (!slot || !['slot1', 'slot2', 'slot3'].includes(slot)) {
    return new Response(JSON.stringify({ error: 'Invalid slot' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  
  const loadReq = new Request('http://do/loadDungeonSlot', {
    method: 'POST',
    body: JSON.stringify({ slot })
  });
  const loadRes = await userAccount.fetch(loadReq);
  const slotData = await loadRes.json();

  return new Response(JSON.stringify(slotData), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

// Dungeon delete handler - delete specific slot
async function handleDungeonDelete(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();
  
  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  
  const userId = userResult.userId;
  const { slot } = await request.json();
  
  if (!slot || !['slot1', 'slot2', 'slot3'].includes(slot)) {
    return new Response(JSON.stringify({ error: 'Invalid slot' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  
  const deleteReq = new Request('http://do/deleteDungeonSlot', {
    method: 'POST',
    body: JSON.stringify({ slot })
  });
  await userAccount.fetch(deleteReq);

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function resolveClassifyUserId(request, env) {
  const url = new URL(request.url);
  let sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    sessionId = String(url.searchParams.get('session') || '').trim() || null;
  }
  if (!sessionId) return null;
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const userRes = await session.fetch(new Request('http://do/getUserId', { method: 'GET' }));
  const userResult = await userRes.json();
  return userResult.userId || null;
}

function classifySyncStub(env, userId) {
  if (!env.CLASSIFY_SYNC || !userId) return null;
  return env.CLASSIFY_SYNC.get(env.CLASSIFY_SYNC.idFromName(String(userId)));
}

function readClassifySyncClientId(request) {
  const fromHeader = String(request.headers.get('X-Classify-Sync-Client') || '').trim();
  return fromHeader ? fromHeader.slice(0, 64) : null;
}

async function notifyClassifySync(env, userId, payload) {
  const stub = classifySyncStub(env, userId);
  if (!stub) return;
  try {
    await stub.fetch(
      new Request('http://do/notify', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    );
  } catch {
    /* sync is best-effort */
  }
}

async function getClassifySyncFingerprint(env, userId) {
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  const dataRes = await userAccount.fetch(new Request('http://do/getClassifySyncMeta', { method: 'GET' }));
  if (!dataRes.ok) return '0';
  const data = await dataRes.json();
  return `${data?.lastUpdated || 0}::${data?.taskCount || 0}`;
}

async function handleClassifyLiveSync(request, env, corsHeaders) {
  const userId = await resolveClassifyUserId(request, env);
  if (!userId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const stub = classifySyncStub(env, userId);
  if (!stub) {
    return new Response(JSON.stringify({ error: 'Sync unavailable' }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (request.headers.get('Upgrade') !== 'websocket') {
    return new Response(JSON.stringify({ error: 'Expected WebSocket upgrade' }), {
      status: 426,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  return stub.fetch(request);
}

async function resolveDeckUserId(request, env) {
  const url = new URL(request.url);
  let sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    sessionId = String(url.searchParams.get('session') || '').trim() || null;
  }
  if (!sessionId) return null;
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const userRes = await session.fetch(new Request('http://do/getUserId', { method: 'GET' }));
  const userResult = await userRes.json();
  return userResult.userId || null;
}

function deckSyncStub(env, userId) {
  if (!env.DECK_SYNC || !userId) return null;
  return env.DECK_SYNC.get(env.DECK_SYNC.idFromName(String(userId)));
}

function readDeckSyncClientId(request) {
  const fromHeader = String(request.headers.get('X-Deck-Sync-Client') || '').trim();
  return fromHeader ? fromHeader.slice(0, 64) : null;
}

async function notifyDeckSync(env, userId, payload) {
  const stub = deckSyncStub(env, userId);
  if (!stub) return;
  try {
    await stub.fetch(
      new Request('http://do/notify', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
    );
  } catch {
    /* sync is best-effort */
  }
}

async function getDeckSyncFingerprint(env, userId) {
  return buildDeckSyncFingerprintForUser(env, userId);
}

async function handleDeckLiveSync(request, env, corsHeaders) {
  const userId = await resolveDeckUserId(request, env);
  if (!userId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const stub = deckSyncStub(env, userId);
  if (!stub) {
    return new Response(JSON.stringify({ error: 'Sync unavailable' }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (request.headers.get('Upgrade') !== 'websocket') {
    return new Response(JSON.stringify({ error: 'Expected WebSocket upgrade' }), {
      status: 426,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  return stub.fetch(request);
}

async function handleDeckD1Backfill(request, env, corsHeaders) {
  const testSecret = String(env.TEST_SECRET || '').trim();
  const provided = String(request.headers.get('X-Test-Secret') || '').trim();
  const autoOk = String(env.DECK_D1_AUTO_BACKFILL || '') === '1';
  if ((!testSecret || provided !== testSecret) && !autoOk) {
    return new Response(JSON.stringify({ error: 'Forbidden' }), {
      status: 403,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (!env.DECK_DB) {
    return new Response(JSON.stringify({ error: 'DECK_DB binding missing' }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const userIds = [];
  const singleUserId = body.userId != null ? String(body.userId).trim() : '';
  if (singleUserId) {
    userIds.push(singleUserId);
  } else if (Array.isArray(body.userIds)) {
    for (const u of body.userIds) {
      const id = u != null ? String(u).trim() : '';
      if (id) userIds.push(id);
    }
  } else {
    const all = await listAllRegistryUserIds(env);
    userIds.push(...all);
  }

  const limit = Math.min(Number(body.limit) || userIds.length, userIds.length);
  const results = [];
  for (let i = 0; i < limit; i++) {
    results.push(await backfillUserDeckToD1(env, userIds[i]));
  }

  return new Response(
    JSON.stringify({
      ok: true,
      scanned: userIds.length,
      processed: results.length,
      deckCount: results.reduce((n, r) => n + (r.deckCount || 0), 0),
      sharesOk: results.reduce((n, r) => n + (r.sharesOk || 0), 0),
      sharesFail: results.reduce((n, r) => n + (r.sharesFail || 0), 0),
      results: body.includeResults ? results : undefined,
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

async function handleDeckSyncVersion(request, env, corsHeaders) {
  const userId = await resolveDeckUserId(request, env);
  if (!userId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const fingerprint = await getDeckSyncFingerprint(env, userId);
  return new Response(JSON.stringify({ fingerprint, ts: Date.now() }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function handleDeckSync(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const deckData = await request.json();
  const sourceClientId = readDeckSyncClientId(request);
  const result = await processDeckSyncPayload(env, userResult.userId, deckData, sourceClientId);

  return new Response(JSON.stringify({ success: true, ...(result || {}) }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function handleDeckLoad(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const deckData = await getDeckDataForUser(env, userResult.userId);
  const { tombstones: _tombstones, ...hydrated } = await hydrateDeckDataForUser(env, userResult.userId, deckData);

  return new Response(JSON.stringify(hydrated), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function handleClassifySyncVersion(request, env, corsHeaders) {
  const userId = await resolveClassifyUserId(request, env);
  if (!userId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const fingerprint = await getClassifySyncFingerprint(env, userId);
  return new Response(JSON.stringify({ fingerprint, ts: Date.now() }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function handleClassifySync(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const classifyData = await request.json();
  const userAccountId = env.USER_ACCOUNT.idFromName(userResult.userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  const updateReq = new Request('http://do/updateClassifyData', {
    method: 'POST',
    body: JSON.stringify(classifyData)
  });
  await userAccount.fetch(updateReq);
  const savedRes = await userAccount.fetch(new Request('http://do/getClassifyData', { method: 'GET' }));
  const savedData = await savedRes.json().catch(() => ({}));

  await notifyClassifySync(env, userResult.userId, {
    type: 'classify',
    ts: Date.now(),
    sourceClientId: readClassifySyncClientId(request),
  });

  return new Response(JSON.stringify({
    success: true,
    completionStates: Array.isArray(savedData?.tasks)
      ? savedData.tasks.map(task => ({
          id: task.id,
          completed: Boolean(task.completed),
          completedDate: task.completedDate || null,
          actualMinutes: task.actualMinutes ?? null,
          completionUpdatedAt: Number(task.completionUpdatedAt) || null,
        }))
      : [],
  }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function handleClassifyLoad(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userAccountId = env.USER_ACCOUNT.idFromName(userResult.userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  const getReq = new Request('http://do/getClassifyData', { method: 'GET' });
  const dataRes = await userAccount.fetch(getReq);
  const classifyData = await dataRes.json();

  return new Response(JSON.stringify(classifyData), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function handleKyrachyngProgressSync(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const payload = await request.json();
  const completed = Array.isArray(payload?.completed)
    ? payload.completed.filter(x => typeof x === 'string')
    : [];

  const userAccountId = env.USER_ACCOUNT.idFromName(userResult.userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  const updateReq = new Request('http://do/updateKyrachyngProgress', {
    method: 'POST',
    body: JSON.stringify({ completed })
  });
  await userAccount.fetch(updateReq);

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function handleKyrachyngProgressLoad(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userAccountId = env.USER_ACCOUNT.idFromName(userResult.userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  const getReq = new Request('http://do/getKyrachyngProgress', { method: 'GET' });
  const dataRes = await userAccount.fetch(getReq);
  const progressData = await dataRes.json();

  return new Response(JSON.stringify(progressData), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function handleEmailPreferences(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const hasEmails = typeof body.dailyChallengeEmails === 'boolean';

  if (!hasEmails) {
    return new Response(JSON.stringify({ error: 'Send dailyChallengeEmails (boolean)' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userId = userResult.userId;
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);

  const getExistingReq = new Request('http://do/getData', { method: 'GET' });
  const existingRes = await userAccount.fetch(getExistingReq);
  const existingProfile = await existingRes.json();
  if (!existingProfile || typeof existingProfile !== 'object') {
    return new Response(JSON.stringify({ error: 'Account not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (hasEmails && body.dailyChallengeEmails === true && existingProfile.emailVerified === false) {
    return new Response(
      JSON.stringify({
        error:
          'Confirm your email address before turning on daily challenge emails. Use the link in the message we sent when you signed up (or sign up again if it failed).',
      }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  if (hasEmails && body.dailyChallengeEmails === true) {
    const emCheck = normalizeEmail(existingProfile.email || '');
    if (!emCheck || !isLikelyRealEmail(emCheck)) {
      return new Response(
        JSON.stringify({
          error:
            'Your account needs a deliverable email address before daily challenge emails can be turned on. Update your email in account settings if needed.',
        }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }
  }

  const wasDigestOn =
    existingProfile.emailPreferences && existingProfile.emailPreferences.dailyChallengeEmails === true;

  const setPayload = { dailyChallengeEmails: body.dailyChallengeEmails };

  const setReq = new Request('http://do/setEmailPreferences', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(setPayload),
  });
  const setRes = await userAccount.fetch(setReq);
  const setResult = await setRes.json();

  if (!setResult.success) {
    return new Response(JSON.stringify({ error: setResult.error || 'Could not save preferences' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const getDataReq = new Request('http://do/getData', { method: 'GET' });
  const dataRes2 = await userAccount.fetch(getDataReq);
  const fresh = await dataRes2.json();

  if (!fresh || typeof fresh !== 'object') {
    return new Response(JSON.stringify({ error: 'Account not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const prefs = fresh.emailPreferences || {};
  const email = normalizeEmail(fresh.email || '');
  const username = fresh.username || 'there';

  let digestWelcomeSent = false;
  let digestWelcomeError = null;

  if (env.DAILY_DIGEST_KV) {
    try {
      await syncDailyDigestKvSubscriber(env, userId, fresh);

      // First-time opt-in: send today's list immediately so users are not waiting for the next daily send.
      const digestOptIn =
        hasEmails &&
        body.dailyChallengeEmails === true &&
        !wasDigestOn &&
        prefs.dailyChallengeEmails === true &&
        shouldReceiveDailyChallengeDigest(fresh) &&
        email &&
        isLikelyRealEmail(email);
      if (digestOptIn) {
          const now = new Date();
          const digestYmd = utcDateString(now);
          const ids = getDailyChallengeIdsForUtcDate(digestYmd);
          try {
            const result = await sendDailyDigestOncePerDay(env, {
              userId,
              email,
              username,
              challengeIds: ids,
              digestYmd,
              instant: true,
            });
            if (result.sent || result.reason === 'already_today') {
              digestWelcomeSent = true;
            }
          } catch (e) {
            const w = summarizeEmailSendError(e);
            digestWelcomeError = w.hint || w.message || String(e?.message || e);
            console.error('digest opt-in welcome send failed:', digestWelcomeError);
          }
        }
    } catch (e) {
      console.error('email-preferences KV update failed:', e?.message || e);
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Could not update challenge-email subscription storage. Try again later.',
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }
  } else if (prefs.dailyChallengeEmails) {
    console.warn('email-preferences: DAILY_DIGEST_KV is not bound; daily challenge emails will not be delivered');
  }

  let warning;
  if (!env.DAILY_DIGEST_KV && prefs.dailyChallengeEmails) {
    warning =
      'Challenge-email list storage is not configured on this Worker; opt-in saved but scheduled sends require DAILY_DIGEST_KV.';
  }
  if (digestWelcomeError) {
    const tail =
      ' You can use “Email daily challenges now” on the dashboard, or wait for the next automatic daily send.';
    warning = (warning ? `${warning} ` : '') + `Today's welcome digest could not be sent: ${digestWelcomeError}.${tail}`;
  }

  return new Response(
    JSON.stringify({
      success: true,
      emailPreferences: prefs,
      ...(warning ? { warning } : {}),
      ...(digestWelcomeSent ? { digestWelcomeSent: true } : {}),
    }),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
}

async function handleHeaderNavPreferences(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (!body || !Array.isArray(body.items)) {
    return new Response(JSON.stringify({ error: 'Send items (array of nav id strings)' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();

  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userId = userResult.userId;
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);

  const doReq = new Request('http://do/setHeaderNavItems', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items: body.items }),
  });
  const doRes = await userAccount.fetch(doReq);
  const result = await doRes.json();

  if (!result.success) {
    return new Response(JSON.stringify({ error: result.error || 'Could not save header links' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(
    JSON.stringify({
      success: true,
      headerNavItems: result.headerNavItems,
    }),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
}

const CONTACT_INBOX_EMAIL = 'caleb@ahrenslabs.com';
const CONTACT_MAX_MESSAGE_LEN = 8000;
const CONTACT_MAX_NAME_LEN = 120;
const CONTACT_RATE_LIMIT_PER_HOUR = 5;

function escapeContactHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function checkContactFormRateLimit(env, clientKey) {
  if (!env.DAILY_DIGEST_KV || !clientKey) return { ok: true };
  const bucket = Math.floor(Date.now() / 3600000);
  const key = `contact-form:${clientKey}:${bucket}`;
  const raw = await env.DAILY_DIGEST_KV.get(key);
  const count = raw ? parseInt(raw, 10) || 0 : 0;
  if (count >= CONTACT_RATE_LIMIT_PER_HOUR) {
    return { ok: false };
  }
  await env.DAILY_DIGEST_KV.put(key, String(count + 1), { expirationTtl: 7200 });
  return { ok: true };
}

async function handleContactForm(request, env, corsHeaders) {
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (!body || typeof body !== 'object') {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const honeypot = String(body.website || body.company || '').trim();
  if (honeypot) {
    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const replyEmail = normalizeEmail(body.email);
  const name = body.name != null ? String(body.name).trim().slice(0, CONTACT_MAX_NAME_LEN) : '';
  const message = body.message != null ? String(body.message).trim() : '';

  if (!replyEmail || !isLikelyRealEmail(replyEmail)) {
    return new Response(JSON.stringify({ error: 'Enter a valid email address so we can reply.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (!message) {
    return new Response(JSON.stringify({ error: 'Message is required.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (message.length > CONTACT_MAX_MESSAGE_LEN) {
    return new Response(JSON.stringify({ error: 'Message is too long.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const clientKey =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    replyEmail;
  const rate = await checkContactFormRateLimit(env, clientKey);
  if (!rate.ok) {
    return new Response(
      JSON.stringify({ error: 'Too many messages from your network. Please try again in an hour.' }),
      {
        status: 429,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  const inbox = String(env.CONTACT_INBOX_EMAIL || CONTACT_INBOX_EMAIL).trim() || CONTACT_INBOX_EMAIL;
  const subject = name ? `Ahrens Labs contact: ${name}` : 'Ahrens Labs contact';
  const textLines = [];
  if (name) textLines.push(`Name: ${name}`);
  textLines.push(`Reply-to: ${replyEmail}`, '', message);
  const text = textLines.join('\n');

  const htmlParts = [];
  if (name) {
    htmlParts.push(`<p style="margin:0 0 10px 0;"><strong>Name:</strong> ${escapeContactHtml(name)}</p>`);
  }
  htmlParts.push(
    `<p style="margin:0 0 16px 0;"><strong>Reply-to:</strong> <a href="mailto:${escapeContactHtml(replyEmail)}">${escapeContactHtml(replyEmail)}</a></p>`,
    `<div style="white-space:pre-wrap;font-size:15px;line-height:1.55;color:#334155;">${escapeContactHtml(message).replace(/\r\n/g, '\n').split('\n').join('<br/>')}</div>`
  );
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"></head><body style="margin:0;padding:24px;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#f8fafc;color:#0f172a;"><div style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:22px 24px;">${htmlParts.join('')}</div></body></html>`;

  try {
    await dispatchTransactionalEmail(env, {
      to: inbox,
      subject,
      html,
      text,
      fromAddr: ADMIN_BROADCAST_FROM_EMAIL,
      fromName: ADMIN_BROADCAST_FROM_NAME,
      headers: {
        'Reply-To': replyEmail,
      },
    });
    return new Response(JSON.stringify({ success: true }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const w = summarizeEmailSendError(err);
    console.error('contact form send failed:', w.code, w.message, w.hint || '');
    return new Response(
      JSON.stringify({
        error: w.hint || w.message || 'Could not send your message. Try again later or email caleb@ahrenslabs.com directly.',
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
}

function handleSportsDigestCatalog(corsHeaders) {
  const now = new Date();
  const teams = getSportsDigestTeamCatalog(now);
  const leagues = getSportsDigestLeagues(now);
  const limitedTimeLeagues = leagues.filter((lg) => lg.limitedTime === true);
  return new Response(
    JSON.stringify({
      teams,
      leagues,
      limitedTimeLeagues,
      presets: SPORTS_DIGEST_PRESETS.filter((p) => p.id !== 'custom'),
      schedulePresets: SPORTS_DIGEST_PRESETS,
      maxTeams: SPORTS_DIGEST_MAX_TEAMS,
      maxCustomTimes: SPORTS_DIGEST_MAX_CUSTOM_TIMES,
      timeZone: 'America/Chicago',
      timeStepMinutes: 15,
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

async function resolveAuthedUserAccount(request, env) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) return { error: 'Not authenticated', status: 401 };

  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const getUserReq = new Request('http://do/getUserId', { method: 'GET' });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();
  if (!userResult.userId) return { error: 'Invalid session', status: 401 };

  const userAccountId = env.USER_ACCOUNT.idFromName(userResult.userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  const getDataReq = new Request('http://do/getData', { method: 'GET' });
  const dataRes = await userAccount.fetch(getDataReq);
  const profile = await dataRes.json();
  if (!profile || typeof profile !== 'object') {
    return { error: 'Account not found', status: 404 };
  }

  return { userId: userResult.userId, userAccount, profile };
}

async function syncSportsDigestKv(env, userId, profile, prefs) {
  if (!env.SPORTS_DIGEST_KV || !userId) {
    return { ok: false, reason: 'kv_not_configured' };
  }
  const key = `sub:${userId}`;
  const normalized = normalizeSportsDigestPrefs(prefs);
  if (!normalized.enabled) {
    await env.SPORTS_DIGEST_KV.delete(key);
    return { ok: true, action: 'deleted' };
  }
  if (!hasConfirmedEmailForProductMail(profile)) {
    return { ok: false, reason: 'email_not_verified' };
  }
  const email = normalizeEmail(profile.email || '');
  if (!email || !isLikelyRealEmail(email)) {
    return { ok: false, reason: 'invalid_email' };
  }
  if (!normalized.teams.length) {
    return { ok: false, reason: 'no_teams' };
  }
  const username = profile.username || 'there';
  let prev = null;
  try {
    prev = await env.SPORTS_DIGEST_KV.get(key, 'json');
  } catch {
    prev = null;
  }
  const record = {
    email,
    username,
    teams: normalized.teams,
    frequency: normalized.frequency,
    customTimes: normalized.frequency === 'custom' ? normalized.customTimes : [],
    customDays: normalized.customDays,
    includeTopHeadlines: normalized.includeTopHeadlines === true,
    scheduleTimeZone: SPORTS_DIGEST_TIME_ZONE,
    scheduleEpoch: SPORTS_DIGEST_SCHEDULE_EPOCH,
    lastSentKeys:
      prev &&
      typeof prev === 'object' &&
      prev.scheduleEpoch === SPORTS_DIGEST_SCHEDULE_EPOCH &&
      Array.isArray(prev.lastSentKeys)
        ? prev.lastSentKeys.slice(-40)
        : [],
    lastSentSlots:
      prev &&
      typeof prev === 'object' &&
      prev.scheduleEpoch === SPORTS_DIGEST_SCHEDULE_EPOCH &&
      Array.isArray(prev.lastSentSlots)
        ? prev.lastSentSlots.slice(-40)
        : [],
  };
  await env.SPORTS_DIGEST_KV.put(key, JSON.stringify(record));
  try {
    const check = await env.SPORTS_DIGEST_KV.get(key, 'json');
    if (!check || check.email !== email || !Array.isArray(check.teams) || !check.teams.length) {
      return { ok: false, reason: 'kv_write_verify_failed' };
    }
  } catch {
    return { ok: false, reason: 'kv_write_verify_failed' };
  }
  console.log('sports-digest KV synced', key, record.frequency, record.customTimes);
  return { ok: true, action: 'put', key };
}

function sportsDigestKvRecordCurrent(kv, prefs, profile) {
  if (!kv || typeof kv !== 'object' || !prefs?.enabled) return false;
  if (!Array.isArray(kv.teams) || !kv.teams.length) return false;
  const email = normalizeEmail(profile?.email || '');
  if (!email || kv.email !== email) return false;
  if (kv.frequency !== prefs.frequency) return false;
  if (kv.includeTopHeadlines !== (prefs.includeTopHeadlines === true)) return false;
  if ((kv.username || 'there') !== (profile?.username || 'there')) return false;
  if (JSON.stringify(kv.teams) !== JSON.stringify(prefs.teams)) return false;
  if (JSON.stringify(kv.customDays || []) !== JSON.stringify(prefs.customDays || [])) return false;
  if (prefs.frequency === 'custom') {
    if (JSON.stringify(kv.customTimes || []) !== JSON.stringify(prefs.customTimes || [])) return false;
  }
  return kv.scheduleEpoch === SPORTS_DIGEST_SCHEDULE_EPOCH;
}

async function fetchUserAccountDataById(env, userId) {
  if (!env.USER_ACCOUNT || !userId) return null;
  try {
    const stub = env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(userId));
    const res = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
    if (!res.ok) return null;
    const profile = await res.json();
    return profile && typeof profile === 'object' ? profile : null;
  } catch {
    return null;
  }
}

async function ensureSportsDigestKvSubscriber(env, userId, profile) {
  if (!env.SPORTS_DIGEST_KV || !userId || !profile || typeof profile !== 'object') return;
  const prefs = normalizeSportsDigestPrefs(profile.emailPreferences?.sportsDigest);
  if (!prefs.enabled) return;
  try {
    const kv = await env.SPORTS_DIGEST_KV.get(`sub:${userId}`, 'json');
    if (sportsDigestKvRecordCurrent(kv, prefs, profile)) return;
  } catch {
    /* fall through to sync */
  }
  const sync = await syncSportsDigestKv(env, userId, profile, prefs);
  if (!sync.ok) {
    console.warn('sports-digest KV repair skipped:', userId, sync.reason);
  }
}

async function handleSportsDigestStatus(request, env, corsHeaders) {
  const auth = await resolveAuthedUserAccount(request, env);
  if (auth.error) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const prefs = normalizeSportsDigestPrefs(auth.profile.emailPreferences?.sportsDigest);
  let kvRecord = null;
  let kvSynced = false;
  let syncReason = null;

  if (env.SPORTS_DIGEST_KV && auth.userId) {
    try {
      kvRecord = await env.SPORTS_DIGEST_KV.get(`sub:${auth.userId}`, 'json');
      kvSynced = !!(
        kvRecord &&
        typeof kvRecord === 'object' &&
        kvRecord.email &&
        Array.isArray(kvRecord.teams) &&
        kvRecord.teams.length
      );
    } catch {
      kvRecord = null;
    }
  }

  if (prefs.enabled && !kvSynced) {
    const sync = await syncSportsDigestKv(env, auth.userId, auth.profile, prefs);
    syncReason = sync.reason || sync.action || null;
    if (sync.ok) {
      try {
        kvRecord = await env.SPORTS_DIGEST_KV.get(`sub:${auth.userId}`, 'json');
        kvSynced = !!(
          kvRecord &&
          typeof kvRecord === 'object' &&
          kvRecord.email &&
          Array.isArray(kvRecord.teams) &&
          kvRecord.teams.length
        );
      } catch {
        kvSynced = false;
      }
    }
  }

  const schedule = resolveScheduleTimes(prefs);
  return new Response(
    JSON.stringify({
      prefs,
      kvSynced,
      syncReason,
      schedule,
      timeZone: SPORTS_DIGEST_TIME_ZONE,
      kvRecord: kvRecord
        ? {
            frequency: kvRecord.frequency,
            customTimes: kvRecord.customTimes,
            customDays: kvRecord.customDays,
            teamCount: kvRecord.teams.length,
          }
        : null,
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

async function handleSportsDigestSendNow(request, env, corsHeaders) {
  const auth = await resolveAuthedUserAccount(request, env);
  if (auth.error) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (auth.profile.emailVerified === false) {
    return new Response(JSON.stringify({ error: 'Confirm your email before sending a preview.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }

  const prefs = normalizeSportsDigestPrefs(auth.profile.emailPreferences?.sportsDigest);
  const requestedTeams = Array.isArray(body.teams)
    ? [...new Set(body.teams.filter((t) => typeof t === 'string'))]
    : [];
  const teams = (requestedTeams.length ? requestedTeams : prefs.teams).slice(0, SPORTS_DIGEST_MAX_TEAMS);
  if (!teams.length) {
    return new Response(JSON.stringify({ error: 'Choose at least one team, then try again.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const email = normalizeEmail(auth.profile.email || '');
  if (!email || !isLikelyRealEmail(email)) {
    return new Response(JSON.stringify({ error: 'Your account needs a valid email address.' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let content;
  // Preview uses the same capped lookback as cron catch-up (tight subrequest budgets).
  const sinceMs = Date.now() - MAX_DIGEST_LOOKBACK_MS;
  const previewPrefs = normalizeSportsDigestPrefs(auth.profile.emailPreferences?.sportsDigest);
  const includeTopHeadlines =
    typeof body.includeTopHeadlines === 'boolean'
      ? body.includeTopHeadlines
      : previewPrefs.includeTopHeadlines;
  try {
    content = await fetchSportsDigestEmailContent(env, {
      teams,
      username: auth.profile.username,
      sinceMs,
      includeTopHeadlines,
    });
  } catch (e) {
    const msg = e?.message || String(e);
    return new Response(
      JSON.stringify({ success: false, step: 'build', error: msg }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    await dispatchTransactionalEmail(env, {
      to: email,
      subject: `[Preview] ${content.subject}`,
      html: content.html,
      text: content.text,
      fromAddr: 'caleb@ahrenslabs.com',
      fromName: 'Digest',
    });
  } catch (e) {
    const summary = summarizeEmailSendError(e);
    return new Response(
      JSON.stringify({
        success: false,
        step: 'send',
        error: summary.message,
        code: summary.code,
        hint: summary.hint,
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  let kvSynced = false;
  if (prefs.enabled) {
    const syncPrefs = { ...prefs, teams: requestedTeams.length ? requestedTeams : prefs.teams };
    const sync = await syncSportsDigestKv(env, auth.userId, auth.profile, syncPrefs);
    kvSynced = sync.ok === true;
  }
  return new Response(
    JSON.stringify({ success: true, to: email, kvSynced, teamCount: teams.length }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

function sportsDigestInternalSecretOk(request, env) {
  const provided = request.headers.get('X-Internal-Secret') || request.headers.get('X-Test-Secret') || '';
  const expected =
    (typeof env.SPORTS_DIGEST_INTERNAL_SECRET === 'string' && env.SPORTS_DIGEST_INTERNAL_SECRET) ||
    (typeof env.TEST_SECRET === 'string' && env.TEST_SECRET) ||
    '';
  return !!(expected && timingSafeEqualStrings(provided, expected));
}

function sportsDigestInternalJson(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

async function readSportsDigestInternalBody(request) {
  try {
    const body = await request.json();
    return body && typeof body === 'object' ? body : {};
  } catch {
    return {};
  }
}

/**
 * Authorize one scheduled Digest candidate and return live prefs for the build.
 * Auth: X-Internal-Secret (TEST_SECRET / SPORTS_DIGEST_INTERNAL_SECRET).
 */
async function handleSportsDigestInternalPrepare(request, env) {
  if (!sportsDigestInternalSecretOk(request, env)) {
    return sportsDigestInternalJson({ ok: false, error: 'Unauthorized' }, 401);
  }
  if (!env.SPORTS_DIGEST_KV) {
    return sportsDigestInternalJson({ ok: false, error: 'SPORTS_DIGEST_KV is not bound' }, 503);
  }
  const body = await readSportsDigestInternalBody(request);
  const key = String(body.key || '');
  const sendKey = String(body.sendKey || '');
  if (!key.startsWith('sub:') || !/^\d{4}-\d{2}-\d{2}\|\d{2}:\d{2}$/.test(sendKey)) {
    return sportsDigestInternalJson({ ok: false, error: 'Invalid candidate' }, 400);
  }
  let raw = await env.SPORTS_DIGEST_KV.get(key, 'json');
  if (!raw || typeof raw !== 'object') {
    return sportsDigestInternalJson({ ok: true, skip: true, reason: 'missing' });
  }
  raw = migrateSubscriberSendState(raw);
  if (subscriberAlreadySent(raw, sendKey)) {
    return sportsDigestInternalJson({ ok: true, skip: true, reason: 'already_sent' });
  }

  const userId = key.slice(4);
  let email = normalizeEmail(raw.email || '');
  let username = raw.username || 'there';
  let teams = normalizeTeamIdsOrdered(raw.teams);
  let frequency = raw.frequency;
  let customTimes = Array.isArray(raw.customTimes) ? raw.customTimes : [];
  let includeTopHeadlines = raw.includeTopHeadlines === true;

  if (userId && env.USER_ACCOUNT) {
    const profile = await fetchUserAccountDataById(env, userId);
    if (!profile) return sportsDigestInternalJson({ ok: true, skip: true, reason: 'no_profile' });
    const livePrefs = normalizeSportsDigestPrefs(profile?.emailPreferences?.sportsDigest);
    if (!livePrefs.enabled) return sportsDigestInternalJson({ ok: true, skip: true, reason: 'opted_out' });
    if (!hasConfirmedEmailForProductMail(profile)) {
      return sportsDigestInternalJson({ ok: true, skip: true, reason: 'unverified' });
    }
    const liveEmail = normalizeEmail(profile.email || email);
    if (!liveEmail || !isLikelyRealEmail(liveEmail)) {
      return sportsDigestInternalJson({ ok: true, skip: true, reason: 'bad_email' });
    }
    email = liveEmail;
    if (profile.username) username = profile.username;
    if (livePrefs.teams.length) teams = livePrefs.teams;
    frequency = livePrefs.frequency;
    customTimes = livePrefs.frequency === 'custom' ? livePrefs.customTimes : [];
    includeTopHeadlines = livePrefs.includeTopHeadlines === true;
  }

  if (!email || !isLikelyRealEmail(email)) {
    return sportsDigestInternalJson({ ok: true, skip: true, reason: 'bad_email' });
  }
  teams = normalizeTeamIdsOrdered(teams);
  if (!teams.length) return sportsDigestInternalJson({ ok: true, skip: true, reason: 'no_teams' });

  return sportsDigestInternalJson({
    ok: true,
    email,
    username,
    teams,
    frequency,
    customTimes,
    includeTopHeadlines,
  });
}

/**
 * Send a built Digest and mark the schedule slot sent.
 * Auth: X-Internal-Secret (TEST_SECRET / SPORTS_DIGEST_INTERNAL_SECRET).
 */
async function handleSportsDigestInternalDeliver(request, env) {
  if (!sportsDigestInternalSecretOk(request, env)) {
    return sportsDigestInternalJson({ ok: false, error: 'Unauthorized' }, 401);
  }
  if (!env.SPORTS_DIGEST_KV) {
    return sportsDigestInternalJson({ ok: false, error: 'SPORTS_DIGEST_KV is not bound' }, 503);
  }
  const body = await readSportsDigestInternalBody(request);
  const key = String(body.key || '');
  const sendKey = String(body.sendKey || '');
  const subject = typeof body.subject === 'string' ? body.subject : '';
  const html = typeof body.html === 'string' ? body.html : '';
  const text = typeof body.text === 'string' ? body.text : '';
  const scheduledMs = typeof body.scheduledMs === 'number' && Number.isFinite(body.scheduledMs) ? body.scheduledMs : Date.now();
  if (!key.startsWith('sub:') || !/^\d{4}-\d{2}-\d{2}\|\d{2}:\d{2}$/.test(sendKey) || !subject || !html) {
    return sportsDigestInternalJson({ ok: false, error: 'Invalid delivery payload' }, 400);
  }

  let raw = await env.SPORTS_DIGEST_KV.get(key, 'json');
  if (!raw || typeof raw !== 'object') {
    return sportsDigestInternalJson({ ok: true, skipped: true, reason: 'missing' });
  }
  raw = migrateSubscriberSendState(raw);
  if (subscriberAlreadySent(raw, sendKey)) {
    return sportsDigestInternalJson({ ok: true, skipped: true, reason: 'already_sent' });
  }

  const userId = key.slice(4);
  let email = normalizeEmail(raw.email || '');
  let username = raw.username || 'there';
  if (userId && env.USER_ACCOUNT) {
    const profile = await fetchUserAccountDataById(env, userId);
    if (!profile) return sportsDigestInternalJson({ ok: true, skipped: true, reason: 'no_profile' });
    const livePrefs = normalizeSportsDigestPrefs(profile?.emailPreferences?.sportsDigest);
    if (!livePrefs.enabled) return sportsDigestInternalJson({ ok: true, skipped: true, reason: 'opted_out' });
    if (!hasConfirmedEmailForProductMail(profile)) {
      return sportsDigestInternalJson({ ok: true, skipped: true, reason: 'unverified' });
    }
    const liveEmail = normalizeEmail(profile.email || email);
    if (!liveEmail || !isLikelyRealEmail(liveEmail)) {
      return sportsDigestInternalJson({ ok: true, skipped: true, reason: 'bad_email' });
    }
    email = liveEmail;
    if (profile.username) username = profile.username;
  }
  if (!email || !isLikelyRealEmail(email)) {
    return sportsDigestInternalJson({ ok: true, skipped: true, reason: 'bad_email' });
  }

  try {
    await dispatchTransactionalEmail(env, {
      to: email,
      subject,
      html,
      text,
      fromAddr: 'caleb@ahrenslabs.com',
      fromName: 'Digest',
    });
  } catch (e) {
    const summary = summarizeEmailSendError(e);
    return sportsDigestInternalJson({ ok: false, error: summary.message, code: summary.code }, 500);
  }

  const updated = applySendKey(raw, sendKey, scheduledMs);
  await env.SPORTS_DIGEST_KV.put(key, JSON.stringify({ ...updated, email, username }));
  return sportsDigestInternalJson({ ok: true, to: email, sendKey });
}

/**
 * Build+send a capped-window Digest for one subscriber by username.
 * Auth: X-Test-Secret (TEST_SECRET) or one-time X-Force-Token matching KV `force-send-token`.
 * Marks today's latest due schedule slot as sent so cron catch-up does not double-send.
 * Body: { "username": "matt" }
 */
async function handleSportsDigestForceSend(request, env, corsHeaders) {
  if (!env.SPORTS_DIGEST_KV) {
    return new Response(JSON.stringify({ error: 'SPORTS_DIGEST_KV is not bound' }), {
      status: 503,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const providedSecret = request.headers.get('X-Test-Secret') || '';
  const expectedSecret = typeof env.TEST_SECRET === 'string' ? env.TEST_SECRET : '';
  const secretOk = !!(expectedSecret && timingSafeEqualStrings(providedSecret, expectedSecret));

  const providedForce = request.headers.get('X-Force-Token') || '';
  let forceOk = false;
  let consumedForceToken = false;
  if (!secretOk && providedForce) {
    const expectedForce = await env.SPORTS_DIGEST_KV.get('force-send-token');
    if (expectedForce && timingSafeEqualStrings(providedForce, expectedForce)) {
      forceOk = true;
      consumedForceToken = true;
    }
  }
  if (!secretOk && !forceOk) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const username = String(body.username || '').trim().toLowerCase();
  if (!username) {
    return new Response(JSON.stringify({ error: 'Body must include { "username": "..." }' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let cursor;
  let matchName = null;
  let raw = null;
  do {
    const list = await env.SPORTS_DIGEST_KV.list({ prefix: 'sub:', cursor });
    for (const { name } of list.keys) {
      const row = await env.SPORTS_DIGEST_KV.get(name, 'json');
      if (!row || typeof row !== 'object') continue;
      if (String(row.username || '').trim().toLowerCase() === username) {
        matchName = name;
        raw = row;
        break;
      }
    }
    if (matchName) break;
    cursor = list.list_complete ? undefined : list.cursor;
  } while (cursor);

  if (!matchName || !raw) {
    return new Response(JSON.stringify({ error: `No digest subscriber for username "${username}"` }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  raw = migrateSubscriberSendState(raw);
  const sendTeams = normalizeTeamIdsOrdered(raw.teams);
  if (!sendTeams.length) {
    return new Response(JSON.stringify({ error: 'Subscriber has no valid teams' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  raw.teams = sendTeams;

  const nowMs = Date.now();
  const ymd = chicagoDateYmd(nowMs);
  const weekday = chicagoWeekdayIndex(nowMs);
  const sendKey =
    subscriberMissedSlotSendKey(raw, ymd, weekday, nowMs) ||
    subscriberSendKey(raw, ymd, chicagoTimeHm(nowMs), weekday, nowMs) ||
    `${ymd}|force`;

  const sinceMs = resolveSubscriberSinceMs(raw, nowMs);
  const includeTopHeadlines = raw.includeTopHeadlines === true;

  let content;
  try {
    content = await fetchSportsDigestEmailContent(env, {
      teams: raw.teams,
      username: raw.username || username,
      sinceMs,
      includeTopHeadlines,
    });
  } catch (e) {
    return new Response(
      JSON.stringify({ success: false, step: 'build', error: e?.message || String(e) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    await dispatchTransactionalEmail(env, {
      to: raw.email,
      subject: content.subject,
      html: content.html,
      text: content.text,
      fromAddr: 'caleb@ahrenslabs.com',
      fromName: 'Digest',
    });
  } catch (e) {
    const summary = summarizeEmailSendError(e);
    return new Response(
      JSON.stringify({ success: false, step: 'send', error: summary.message, code: summary.code }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const updated = applySendKey(raw, sendKey, nowMs);
  await env.SPORTS_DIGEST_KV.put(
    matchName,
    JSON.stringify({ ...updated, email: raw.email, username: raw.username })
  );
  if (consumedForceToken) {
    try {
      await env.SPORTS_DIGEST_KV.delete('force-send-token');
    } catch (e) {
      console.warn('force-send-token delete failed', e?.message || e);
    }
  }

  return new Response(
    JSON.stringify({
      success: true,
      username: raw.username,
      to: raw.email,
      sendKey,
      teams: raw.teams.length,
      lookbackHours: Math.round((nowMs - sinceMs) / 3600000),
      includeTopHeadlines,
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

async function handleSportsDigestPreferences(request, env, corsHeaders) {
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const validated = validateSportsDigestSave(body);
  if (!validated.ok) {
    return new Response(JSON.stringify({ error: validated.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const auth = await resolveAuthedUserAccount(request, env);
  if (auth.error) {
    return new Response(JSON.stringify({ error: auth.error }), {
      status: auth.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (validated.prefs.enabled && auth.profile.emailVerified === false) {
    return new Response(
      JSON.stringify({
        error:
          'Confirm your email address before turning on Digest. Use the link in the message we sent when you signed up.',
      }),
      {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  if (validated.prefs.enabled) {
    const emCheck = normalizeEmail(auth.profile.email || '');
    if (!emCheck || !isLikelyRealEmail(emCheck)) {
      return new Response(
        JSON.stringify({
          error:
            'Your account needs a deliverable email address before Digest can be turned on.',
        }),
        {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }
  }

  const setReq = new Request('http://do/setSportsDigestPreferences', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(validated.prefs),
  });
  const setRes = await auth.userAccount.fetch(setReq);
  const setResult = await setRes.json();
  if (!setResult.success) {
    return new Response(JSON.stringify({ error: setResult.error || 'Could not save preferences' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const getDataReq = new Request('http://do/getData', { method: 'GET' });
  const dataRes2 = await auth.userAccount.fetch(getDataReq);
  const fresh = await dataRes2.json();
  const prefs = normalizeSportsDigestPrefs(fresh?.emailPreferences?.sportsDigest);

  let warning;
  let kvSync = { ok: false, reason: 'not_attempted' };
  try {
    kvSync = await syncSportsDigestKv(env, auth.userId, fresh, prefs);
    if (validated.prefs.enabled && !kvSync.ok) {
      console.warn('sports-digest KV sync failed:', auth.userId, kvSync.reason);
      return new Response(
        JSON.stringify({
          success: false,
          error:
            'Preferences saved to your account, but scheduled email registration failed (' +
            (kvSync.reason || 'unknown') +
            '). Try reloading and saving again.',
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }
  } catch (e) {
    console.error('sports-digest KV update failed:', e?.message || e);
    if (validated.prefs.enabled) {
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Could not update Digest subscription storage. Try again later.',
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }
  }

  if (!env.SPORTS_DIGEST_KV && validated.prefs.enabled) {
    warning =
      'Digest list storage is not configured on this Worker; preferences saved but scheduled sends require SPORTS_DIGEST_KV.';
  }

  return new Response(
    JSON.stringify({
      success: true,
      sportsDigest: prefs,
      emailPreferences: {
        ...(fresh.emailPreferences || {}),
        sportsDigest: prefs,
      },
      ...(warning ? { warning } : {}),
      kvSynced: kvSync.ok === true,
    }),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
}

// Get user data handler
async function handleGetUser(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  if (!sessionId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  
  const getUserReq = new Request('http://do/getUserId', {
    method: 'GET'
  });
  const userRes = await session.fetch(getUserReq);
  const userResult = await userRes.json();
  
  if (!userResult.userId) {
    return new Response(JSON.stringify({ error: 'Invalid session' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userAccountId = env.USER_ACCOUNT.idFromName(userResult.userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);
  
  const getDataReq = new Request('http://do/getData', {
    method: 'GET',
    headers: { [SEEN_HEADER]: '1' },
  });
  
  const dataRes = await userAccount.fetch(getDataReq);
  const userData = await dataRes.json();

  if (userData == null || typeof userData !== 'object') {
    return new Response(JSON.stringify({ error: 'Account not found' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    await syncDailyDigestKvSubscriber(env, userResult.userId, userData);
  } catch (e) {
    console.warn('syncDailyDigestKvSubscriber on getUser failed:', e?.message || e);
  }
  try {
    await ensureSportsDigestKvSubscriber(env, userResult.userId, userData);
  } catch (e) {
    console.warn('ensureSportsDigestKvSubscriber on getUser failed:', e?.message || e);
  }

  // Soft presence ping — Cache API only (no KV/DO). Best-effort; never blocks the profile response.
  try {
    await markPresent(userResult.userId, userData.username);
  } catch {
    /* ignore */
  }

  return new Response(JSON.stringify(userData), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function sessionUserId(env, sessionId) {
  if (!sessionId) return null;
  const session = env.SESSION.get(env.SESSION.idFromName(sessionId));
  const userRes = await session.fetch(new Request('http://do/getUserId', { method: 'GET' }));
  const userResult = await userRes.json();
  return userResult && userResult.userId ? String(userResult.userId) : null;
}

async function handlePresencePing(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const userId = await sessionUserId(env, sessionId);
  if (!userId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  let username = '';
  try {
    const account = env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(userId));
    const dataRes = await account.fetch(new Request('http://do/getData', { method: 'GET' }));
    const row = await dataRes.json();
    username = row && row.username != null ? String(row.username) : '';
  } catch {
    /* still mark by id */
  }
  await markPresent(userId, username);
  return new Response(JSON.stringify({ success: true, online: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function handlePresenceCheck(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const userId = await sessionUserId(env, sessionId);
  if (!userId) {
    return new Response(JSON.stringify({ error: 'Not authenticated' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const userIds = Array.isArray(body.userIds) ? body.userIds.slice(0, 100) : [];
  const usernames = Array.isArray(body.usernames) ? body.usernames.slice(0, 100) : [];
  const result = await checkPresent({ userIds, usernames });
  return new Response(JSON.stringify({ success: true, ...result }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function enrichAdminAccountsOnline(accounts) {
  if (!Array.isArray(accounts) || !accounts.length) return;
  const batch = 20;
  for (let i = 0; i < accounts.length; i += batch) {
    const slice = accounts.slice(i, i + batch);
    await Promise.all(
      slice.map(async (a) => {
        const online =
          (await isPresentByUserId(a.userId)) ||
          (a.doUserId && a.doUserId !== a.userId ? await isPresentByUserId(a.doUserId) : false);
        a.online = !!online;
      })
    );
  }
}

// Helper functions
function parseBearerToken(authHeader) {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const m = authHeader.match(/^Bearer\s+(\S+)/i);
  return m ? m[1] : null;
}

function normalizeLoginUsername(s) {
  if (s == null || typeof s !== 'string') return '';
  return s.trim().toLowerCase();
}

function normalizeUsernameForIndex(username) {
  return normalizeLoginUsername(username);
}

function normalizeEmail(email) {
  if (email == null || typeof email !== 'string') return '';
  return email.trim().toLowerCase();
}

function isValidIanaTimeZone(timeZone) {
  if (typeof timeZone !== 'string' || !timeZone.trim()) return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: timeZone.trim() });
    return true;
  } catch {
    return false;
  }
}

function hourInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour: '2-digit',
    hour12: false,
    hourCycle: 'h23',
  }).formatToParts(date);
  const h = parts.find((p) => p.type === 'hour');
  let n = h ? parseInt(h.value, 10) : 0;
  if (!Number.isFinite(n)) n = 0;
  if (n === 24) n = 0;
  return n;
}

function minuteInTimeZone(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    minute: '2-digit',
  }).formatToParts(date);
  const p = parts.find((x) => x.type === 'minute');
  let n = p ? parseInt(p.value, 10) : 0;
  if (!Number.isFinite(n)) n = 0;
  return Math.min(59, Math.max(0, n));
}

/** Daily digest send time in UTC — `DIGEST_SEND_UTC_HOUR` / `DIGEST_SEND_UTC_MINUTE` in wrangler [vars]. Defaults 7, 0. */
function getDigestSendUtcHM(env) {
  const hRaw = env.DIGEST_SEND_UTC_HOUR;
  const mRaw = env.DIGEST_SEND_UTC_MINUTE;
  const hs = hRaw != null && String(hRaw).trim() !== '' ? String(hRaw).trim() : '7';
  const ms = mRaw != null && String(mRaw).trim() !== '' ? String(mRaw).trim() : '0';
  let h = parseInt(hs, 10);
  let m = parseInt(ms, 10);
  if (!Number.isFinite(h) || h < 0 || h > 23) h = 7;
  if (!Number.isFinite(m) || m < 0 || m > 59) m = 0;
  return { hour: h, minute: m };
}

function ymdInTimeZone(date, timeZone) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

/** For /api/login only: accept any plausible email so legacy accounts work (signup still uses isLikelyRealEmail). */
function looksLikeEmailForLogin(raw) {
  if (raw == null || typeof raw !== 'string') return false;
  const t = raw.trim();
  if (!t.includes('@')) return false;
  const n = normalizeEmail(t);
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/i.test(n);
}

function hasReasonableEmailShape(normalized) {
  const at = normalized.indexOf('@');
  if (at < 1) return false;
  const local = normalized.slice(0, at);
  const domain = normalized.slice(at + 1);
  if (!domain.includes('.')) return false;
  if (local.length > 64 || domain.length > 253) return false;
  if (local.startsWith('.') || local.endsWith('.') || local.includes('..')) return false;
  if (domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) return false;
  if (
    domain.endsWith('.local') ||
    domain.endsWith('.test') ||
    domain.endsWith('.invalid') ||
    domain.endsWith('.localhost')
  ) {
    return false;
  }
  for (const label of domain.split('.')) {
    if (!label || label.length > 63) return false;
    if (label.startsWith('-') || label.endsWith('-')) return false;
  }
  return true;
}

function isLikelyRealEmail(email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return false;
  const emailRegex = /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i;
  if (!emailRegex.test(normalized)) return false;
  if (!hasReasonableEmailShape(normalized)) return false;
  const domain = normalized.split('@')[1] || '';
  return !DISPOSABLE_EMAIL_DOMAINS.has(domain);
}

/**
 * Reject domains with no deliverable MX (NXDOMAIN, null MX, or no MX at all).
 * Does not fall back to A/AAAA — many parked domains have a website record but no mail.
 * Uses Cloudflare DNS-over-HTTPS; fails open on resolver errors so outages do not block signups.
 */
async function verifySignupEmailDomain(domain) {
  const d = String(domain || '').trim().toLowerCase();
  if (!d || !d.includes('.')) return false;

  const headers = { Accept: 'application/dns-json' };

  try {
    const mxRes = await fetch(`https://cloudflare-dns.com/dns-query?name=${encodeURIComponent(d)}&type=MX`, {
      headers,
    });
    if (!mxRes.ok) return true;
    const mxJson = await mxRes.json();
    if (mxJson.Status === 3) return false;
    if (mxJson.Status !== 0) return true;

    const mxRecords = (mxJson.Answer || []).filter((a) => a.type === 15);
    if (mxRecords.length === 0) return false;

    const hasDeliverableMx = mxRecords.some((a) => {
      const raw = String(a.data || '').trim();
      if (raw === '0 .' || raw === '0.') return false;
      const parts = raw.split(/\s+/).filter(Boolean);
      if (parts.length >= 2 && parts[0] === '0' && parts[1] === '.') return false;
      return true;
    });
    return hasDeliverableMx;
  } catch (e) {
    console.warn('verifySignupEmailDomain', d, e?.message || e);
    return true;
  }
}

/** Product / marketing email: only skip accounts that explicitly have not confirmed (new signups). Legacy rows may omit the flag. */
function hasConfirmedEmailForProductMail(row) {
  return row && row.emailVerified !== false;
}

/** Authoritative gate for scheduled TrifangX daily challenge roundup mail. */
function shouldReceiveDailyChallengeDigest(profile) {
  if (!profile || typeof profile !== 'object') return false;
  const prefs = profile.emailPreferences || {};
  if (prefs.dailyChallengeEmails !== true) return false;
  if (!hasConfirmedEmailForProductMail(profile)) return false;
  const email = normalizeEmail(profile.email || '');
  if (!email || !isLikelyRealEmail(email)) return false;
  return true;
}

/** Keep DAILY_DIGEST_KV `sub:{userId}` aligned with live email prefs (add or remove). */
async function syncDailyDigestKvSubscriber(env, userId, profile) {
  if (!env.DAILY_DIGEST_KV || !userId) return { subscribed: false, changed: false };
  const key = `sub:${userId}`;
  if (!shouldReceiveDailyChallengeDigest(profile)) {
    try {
      const hit = await env.DAILY_DIGEST_KV.get(key);
      if (hit != null) {
        await env.DAILY_DIGEST_KV.delete(key);
        return { subscribed: false, changed: true };
      }
    } catch (e) {
      console.warn('syncDailyDigestKvSubscriber delete failed:', userId, e?.message || e);
    }
    return { subscribed: false, changed: false };
  }
  const email = normalizeEmail(profile.email || '');
  const username = profile.username || 'there';
  let prev = null;
  try {
    prev = await env.DAILY_DIGEST_KV.get(key, 'json');
  } catch {
    prev = null;
  }
  if (
    prev &&
    typeof prev === 'object' &&
    prev.email === email &&
    (prev.username || 'there') === username
  ) {
    return { subscribed: true, changed: false };
  }
  await env.DAILY_DIGEST_KV.put(
    key,
    JSON.stringify({
      email,
      username,
      lastDigestLocalYmd:
        prev && typeof prev === 'object' && typeof prev.lastDigestLocalYmd === 'string'
          ? prev.lastDigestLocalYmd
          : undefined,
    })
  );
  return { subscribed: true, changed: true };
}

/** @deprecated — use syncDailyDigestKvSubscriber */
async function ensureDigestKvSubscriber(env, userId, profile) {
  await syncDailyDigestKvSubscriber(env, userId, profile);
}

function generateUserId(email) {
  // Simple hash function for user ID
  let hash = 0;
  for (let i = 0; i < email.length; i++) {
    const char = email.charCodeAt(i);
    hash = ((hash << 5) - hash) + char;
    hash = hash & hash; // Convert to 32bit integer
  }
  return `user_${Math.abs(hash)}`;
}

function generateSessionId() {
  // Generate a random session ID
  return `sess_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
}

function generateVerificationToken() {
  // Generate a random verification token
  return `verify_${Date.now()}_${Math.random().toString(36).substr(2, 16)}`;
}

/** Cloudflare Email Service sometimes returns slightly different result shapes. */
function extractCloudflareEmailMessageId(result) {
  if (result == null) return '';
  if (typeof result === 'string') return result.trim();
  if (typeof result !== 'object') return '';
  const candidates = [result.messageId, result.MessageId, result.id];
  for (const c of candidates) {
    if (typeof c === 'string' && c.trim()) return c.trim();
  }
  return '';
}

/** Safe to return to the client: helps explain E_SENDER_NOT_VERIFIED etc. */
function summarizeEmailSendError(err) {
  const code = typeof err?.code === 'string' ? err.code : null;
  const rawMsg = typeof err?.message === 'string' ? err.message : String(err || 'Unknown error');
  const hints = {
    E_SENDER_NOT_VERIFIED:
      'Cloudflare rejected the From address — complete Email Sending setup for your domain and use a verified sender (match SENDER_EMAIL in wrangler).',
    E_SENDER_DOMAIN_NOT_AVAILABLE:
      'Domain is not onboarded to Cloudflare Email Sending for this zone.',
    E_RECIPIENT_NOT_ALLOWED:
      'Cloudflare is still restricting this recipient (dashboard or account allowlist). Fix the Send Email binding in the dashboard, or bypass Cloudflare: wrangler secret put RESEND_API_KEY then set TRANSACTIONAL_EMAIL_VIA = "resend" in [vars] (or Worker vars) and redeploy.',
    E_RECIPIENT_SUPPRESSED:
      'That recipient is suppressed (bounce/spam) at the email provider.',
    E_RATE_LIMIT_EXCEEDED: 'Email rate limit exceeded; retry later.',
    E_DAILY_LIMIT_EXCEEDED: 'Daily send quota exceeded on your Cloudflare plan.',
    E_DELIVERY_FAILED: 'Handoff to recipient mail servers failed (not an app bug).',
    E_VALIDATION_ERROR: 'Invalid to/from/subject payload.',
    E_FIELD_MISSING: 'Missing to, from, or subject.',
    E_NO_MESSAGE_ID:
      'Email send returned no message id — check Workers runtime / upgrade wrangler; or set RESEND_API_KEY as fallback.',
    RESEND_SUPPRESSED:
      'Resend is blocking this inbox (suppression list — usually after an earlier bounce). Use another email, or remove the address in Resend → Suppressions, then try again.',
  };
  const hint = (code && hints[code]) || null;
  return { code, message: rawMsg, hint };
}

function senderDomainFromEnv(env, fromAddr) {
  const addr = String(fromAddr || env.SENDER_EMAIL || env.VERIFICATION_FROM_EMAIL || 'ahrenslabs.com').trim();
  const at = addr.indexOf('@');
  return at >= 0 ? addr.slice(at + 1).toLowerCase() : 'ahrenslabs.com';
}

/** Human-readable UTC calendar label for digest subjects (YYYY-MM-DD in). */
function formatDigestSubjectDate(ymd) {
  const parts = String(ymd || '')
    .trim()
    .split('-')
    .map((x) => parseInt(x, 10));
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return String(ymd || '').trim();
  const [y, m, d] = parts;
  try {
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    });
  } catch {
    return String(ymd);
  }
}

/** Headers so automated mail (e.g. daily digest) is not grouped into other Ahrens Labs threads. */
function buildStandaloneEmailHeaders(env, { kind, digestYmd, fromAddr } = {}) {
  const domain = senderDomainFromEnv(env, fromAddr);
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 12)}`;
  const refId = [kind || 'mail', digestYmd || 'nodate', rand].filter(Boolean).join('-');
  return {
    'Message-ID': `<${refId}@${domain}>`,
    'X-Entity-Ref-ID': refId,
  };
}

async function fetchResendEmailStatus(apiKey, emailId) {
  const res = await fetch(`https://api.resend.com/emails/${encodeURIComponent(emailId)}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const raw = await res.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data, raw: raw.slice(0, 800) };
}

async function fetchResendDomains(apiKey) {
  const res = await fetch('https://api.resend.com/domains', {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const raw = await res.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data, raw: raw.slice(0, 1200) };
}

/** GET /suppressions/{email} — 200 if suppressed, 404 if clear. */
async function fetchResendSuppression(apiKey, email) {
  const res = await fetch(`https://api.resend.com/suppressions/${encodeURIComponent(String(email || '').trim())}`, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const raw = await res.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data, raw: raw.slice(0, 800) };
}

async function removeResendSuppression(apiKey, email) {
  const res = await fetch(`https://api.resend.com/suppressions/${encodeURIComponent(String(email || '').trim())}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  const raw = await res.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  return { ok: res.ok, status: res.status, data, raw: raw.slice(0, 800) };
}

/**
 * If Resend previously bounced this address (common after MX/routing was fixed),
 * clear bounce suppressions so confirmation mail can go through once.
 * Complaint/manual suppressions are left alone.
 */
async function clearResendBounceSuppressionIfPresent(apiKey, email) {
  const em = normalizeEmail(email);
  if (!em || !apiKey) return { cleared: false };
  const existing = await fetchResendSuppression(apiKey, em);
  if (!existing.ok || existing.status === 404) return { cleared: false, present: false };
  const origin = String(existing.data?.origin || existing.data?.data?.origin || '').toLowerCase();
  if (origin && origin !== 'bounce') {
    return { cleared: false, present: true, origin, blocked: true };
  }
  const removed = await removeResendSuppression(apiKey, em);
  console.log('Resend suppression remove', { email: em, origin: origin || 'unknown', ok: removed.ok, status: removed.status });
  return { cleared: removed.ok, present: true, origin: origin || 'bounce', removeStatus: removed.status };
}

// Resend fallback when Cloudflare EmailService send fails or EMAIL binding is absent.
async function sendViaResend(env, { fromAddr, fromName, to, subject, html, text, headers, replyTo }) {
  const key = env.RESEND_API_KEY;
  if (!key || typeof key !== 'string') {
    throw new Error('RESEND_API_KEY is not set');
  }
  const toAddr = normalizeEmail(to) || String(to || '').trim();
  // Bounce suppressions block delivery silently (API may still return an id). Clear bounce
  // entries before send; complainers stay blocked with a clear error.
  const cleared = await clearResendBounceSuppressionIfPresent(key, toAddr);
  if (cleared.blocked) {
    const err = new Error(
      'That inbox is blocked from receiving mail from us (Resend suppression). Use a different email, or remove it from Resend → Suppressions.'
    );
    err.code = 'RESEND_SUPPRESSED';
    throw err;
  }
  // Resend can still mark the next send "suppressed" if we fire immediately after DELETE.
  if (cleared.cleared) {
    await new Promise((r) => setTimeout(r, 800));
  }

  const displayName = (fromName != null && String(fromName).trim()) || 'Ahrens Labs';
  const from = `${displayName} <${fromAddr}>`;
  const payload = {
    from,
    to: [toAddr],
    subject,
    html,
    text,
    ...(headers && typeof headers === 'object' && Object.keys(headers).length ? { headers } : {}),
  };
  const reply = replyTo != null ? String(replyTo).trim() : '';
  if (reply) payload.reply_to = reply;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  const raw = await res.text();
  let data = null;
  try {
    data = raw ? JSON.parse(raw) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const msg = (data && (data.message || data.name)) || raw || res.statusText;
    console.error('Resend send failed', res.status, msg);
    const err = new Error(typeof msg === 'string' ? msg : `Resend HTTP ${res.status}`);
    if (/suppressed/i.test(String(msg))) err.code = 'RESEND_SUPPRESSED';
    throw err;
  }
  const resendId = data && typeof data.id === 'string' ? data.id.trim() : '';
  if (!resendId) {
    console.error('Resend response missing id', raw);
    throw new Error('Resend accepted the request but returned no message id');
  }
  console.log('Resend send ok', {
    id: resendId,
    subject,
    to: toAddr,
    from,
    clearedBounceSuppression: !!cleared.cleared,
  });
  return { provider: 'resend', messageId: resendId, clearedBounceSuppression: !!cleared.cleared };
}

/** Prefer EMAIL_TRANSACTIONAL so an old "EMAIL" binding with dashboard allowlist does not block arbitrary recipients. */
function getCloudflareEmailBinding(env) {
  return env.EMAIL_TRANSACTIONAL || env.EMAIL;
}

/** Prefer GRACE_EMAIL_SEND — unrestricted binding for graceahrens.com mail. */
function getGraceEmailBinding(env) {
  return env.GRACE_EMAIL_SEND || env.EMAIL_TRANSACTIONAL || env.EMAIL;
}

const GRACE_SENDER_ERRORS = new Set([
  'E_SENDER_NOT_VERIFIED',
  'E_SENDER_DOMAIN_NOT_AVAILABLE',
]);

async function sendViaCloudflareBinding(cfMail, { fromAddr, fromName, to, bcc, subject, html, text, replyTo, headers }) {
  const sendPayload = {
    from: { email: fromAddr, name: fromName },
    to,
    subject,
    html,
    text,
  };
  if (bcc) sendPayload.bcc = bcc;
  if (replyTo) sendPayload.replyTo = replyTo;
  if (headers && typeof headers === 'object' && Object.keys(headers).length) {
    sendPayload.headers = headers;
  }

  const result = await cfMail.send(sendPayload);
  const messageId = extractCloudflareEmailMessageId(result);
  if (!messageId) {
    console.warn('EmailService send returned no messageId; treating as delivered', { subject, to, fromAddr });
    return { provider: 'cloudflare', messageId: '', fromAddr };
  }
  console.log('Grace Ahrens EmailService send ok', { messageId, subject, to, fromAddr });
  return { provider: 'cloudflare', messageId, fromAddr };
}

/** Grace Ahrens mail — Cloudflare Email Sending only (never Resend). */
async function dispatchCloudflareEmailOnly(env, {
  to,
  bcc,
  subject,
  html,
  text,
  fromAddr,
  fromName,
  replyTo,
  headers,
}) {
  const cfMail = getGraceEmailBinding(env);
  if (!cfMail) {
    const err = new Error(
      'Cloudflare Email Sending is not configured (missing GRACE_EMAIL_SEND binding on chess-accounts).'
    );
    err.code = 'missing_email_binding';
    throw err;
  }

  const primaryFrom = String(fromAddr || '').trim();
  const fallbackFrom = String(env.GRACE_FALLBACK_FROM_EMAIL || 'caleb@ahrenslabs.com').trim();
  const displayName = String(fromName || env.GRACE_FROM_NAME || 'Grace Ahrens').trim();
  const sendOpts = { fromName: displayName, to, bcc, subject, html, text, replyTo, headers };

  try {
    const result = await sendViaCloudflareBinding(cfMail, { ...sendOpts, fromAddr: primaryFrom });
    return result;
  } catch (err) {
    console.error('Grace Ahrens EmailService send failed', {
      code: err?.code,
      message: err?.message,
      subject,
      to,
      fromAddr: primaryFrom,
    });

    if (
      GRACE_SENDER_ERRORS.has(err?.code) &&
      fallbackFrom &&
      primaryFrom !== fallbackFrom
    ) {
      console.warn('Retrying Grace mail with verified ahrenslabs sender until graceahrens.com is onboarded', {
        code: err.code,
        primaryFrom,
        fallbackFrom,
      });
      try {
        const retry = await sendViaCloudflareBinding(cfMail, { ...sendOpts, fromAddr: fallbackFrom });
        return { ...retry, usedFallbackSender: true };
      } catch (retryErr) {
        console.error('Grace Ahrens fallback sender also failed', {
          code: retryErr?.code,
          message: retryErr?.message,
        });
        throw retryErr;
      }
    }

    if (err?.code === 'E_RECIPIENT_NOT_ALLOWED') {
      const hint = new Error(
        'Cloudflare blocked this recipient (E_RECIPIENT_NOT_ALLOWED). In the dashboard, open Workers → chess-accounts → Settings → Bindings and ensure GRACE_EMAIL_SEND has no destination allowlist. Also onboard graceahrens.com under Email → Email Sending.'
      );
      hint.code = err.code;
      throw hint;
    }

    throw err;
  }
}

/** Grace Ahrens site mail — Cloudflare (GRACE_EMAIL_SEND) first, then Resend; always prefer grace@ as From. */
async function dispatchGraceAhrensEmail(env, opts) {
  const graceFrom = String(env.GRACE_SENDER_EMAIL || 'grace@ahrenslabs.com').trim();
  const fallbackFrom = String(env.GRACE_FALLBACK_FROM_EMAIL || 'caleb@ahrenslabs.com').trim();
  const defaultReplyTo = String(env.GRACE_REPLY_TO_EMAIL || 'grace@graceahrens.com').trim();
  const fromName = String(
    opts.fromName || (opts.from && opts.from.name) || env.GRACE_FROM_NAME || 'Grace Ahrens'
  ).trim();
  const sendOpts = {
    ...opts,
    fromAddr: graceFrom,
    fromName,
    replyTo: opts.replyTo || defaultReplyTo,
  };

  try {
    const result = await dispatchCloudflareEmailOnly(env, sendOpts);
    return {
      ...result,
      fromAddr: result.fromAddr || (result.usedFallbackSender ? fallbackFrom : graceFrom),
    };
  } catch (cfErr) {
    if (!env.RESEND_API_KEY || typeof env.RESEND_API_KEY !== 'string') {
      throw cfErr;
    }
    console.warn('Grace Cloudflare send failed, trying Resend', {
      code: cfErr?.code,
      message: cfErr?.message,
    });
    let lastErr = cfErr;
    for (const addr of [graceFrom, fallbackFrom]) {
      try {
        const result = await sendViaResend(env, {
          ...opts,
          fromAddr: addr,
          fromName,
          replyTo: sendOpts.replyTo,
        });
        return {
          ...result,
          fromAddr: addr,
          usedFallbackSender: addr !== graceFrom,
        };
      } catch (err) {
        lastErr = err;
        if (addr === fallbackFrom) throw err;
        console.warn('Grace Resend failed with grace@, trying fallback sender', {
          message: err?.message,
        });
      }
    }
    throw lastErr;
  }
}

async function dispatchTransactionalEmail(env, {
  to,
  bcc,
  subject,
  html,
  text,
  fromAddr: fromOverride,
  fromName: fromNameOverride,
  replyTo,
  headers,
}) {
  const envFrom = String(env.SENDER_EMAIL || env.VERIFICATION_FROM_EMAIL || '').trim();
  const fromAddr = String(fromOverride || envFrom).trim();
  const fromName =
    fromNameOverride != null && String(fromNameOverride).trim()
      ? String(fromNameOverride).trim()
      : String(env.TRANSACTIONAL_FROM_NAME || 'Ahrens Labs').trim() || 'Ahrens Labs';
  if (!fromAddr) {
    throw new Error('Set SENDER_EMAIL to a verified sender (Resend or Cloudflare Email Service domain).');
  }
  if (
    !fromOverride &&
    (fromAddr.includes('YOUR_DOMAIN') ||
      fromAddr === 'digest@example.com' ||
      fromAddr === 'noreply@example.com')
  ) {
    throw new Error(
      'Set SENDER_EMAIL in wrangler.toml (or dashboard) to a verified address on your Cloudflare Email Sending domain.'
    );
  }

  const via = String(env.TRANSACTIONAL_EMAIL_VIA || '').trim().toLowerCase();
  if (via === 'resend') {
    if (!env.RESEND_API_KEY || typeof env.RESEND_API_KEY !== 'string') {
      throw new Error(
        'TRANSACTIONAL_EMAIL_VIA=resend requires wrangler secret put RESEND_API_KEY (and SENDER_EMAIL verified in Resend).'
      );
    }
    return await sendViaResend(env, {
      fromAddr,
      fromName,
      to,
      subject,
      html,
      text,
      headers,
      replyTo,
    });
  }

  const cfMail = getCloudflareEmailBinding(env);
  if (cfMail) {
    try {
      // Same shape as sports-digest: structured `from` + send() on [[send_email]] binding (see wrangler.toml).
      const sendPayload = {
        from: { email: fromAddr, name: fromName },
        to,
        subject,
        html,
        text,
      };
      if (bcc) sendPayload.bcc = bcc;
      if (replyTo) sendPayload.replyTo = replyTo;
      if (headers && typeof headers === 'object' && Object.keys(headers).length) {
        sendPayload.headers = headers;
      }
      const result = await cfMail.send(sendPayload);
      const messageId = extractCloudflareEmailMessageId(result);
      if (!messageId) {
        // Do not fall back to Resend — send() may have succeeded; missing id caused duplicate mail.
        console.warn('EmailService send returned no messageId; treating as delivered', { subject, to });
        return { provider: 'cloudflare', messageId: '' };
      }
      console.log('EmailService send ok', { messageId, subject, to });
      return { provider: 'cloudflare', messageId };
    } catch (err) {
      console.error('EmailService send failed', {
        code: err?.code,
        message: err?.message,
        subject,
        to,
      });
      if (
        env.RESEND_API_KEY &&
        typeof env.RESEND_API_KEY === 'string' &&
        err?.code !== 'E_NO_MESSAGE_ID'
      ) {
        console.log('Falling back to Resend after EmailService error', err?.code || '');
        return await sendViaResend(env, { fromAddr, fromName, to, subject, html, text, headers });
      }
      if (err?.code === 'E_RECIPIENT_NOT_ALLOWED') {
        const hint = new Error(
          'Cloudflare blocked this recipient (E_RECIPIENT_NOT_ALLOWED). Set wrangler secret RESEND_API_KEY and redeploy, ' +
            'or add TRANSACTIONAL_EMAIL_VIA = "resend" in [vars] to send only via Resend.'
        );
        hint.code = err.code;
        throw hint;
      }
      throw err;
    }
  }

  if (env.RESEND_API_KEY) {
    return await sendViaResend(env, { fromAddr, fromName, to, subject, html, text, headers });
  }

  throw new Error(
    'No email transport: run `wrangler secret put RESEND_API_KEY` (https://resend.com — works on Workers Free), ' +
      'or upgrade to Workers Paid and add [[send_email]] for Cloudflare Email Service.'
  );
}

function applyBroadcastTemplate(str, { username, email }) {
  if (str == null) return '';
  const u = username != null ? String(username) : '';
  const e = email != null ? String(email) : '';
  return String(str)
    .replace(/\{\{username\}\}/g, u || 'there')
    .replace(/\{\{email\}\}/g, e);
}

/** Leading bracket tags used on admin-only preview/test mail — never on real recipient sends. */
const ADMIN_PREVIEW_SUBJECT_PREFIX_RE =
  /^\[(?:preview|group\s+preview|broadcast\s+preview|welcome\s+bulk\s+preview|test)(?:\s+[^\]]*)?\]\s*/i;

function stripAdminPreviewSubjectMarkers(subject) {
  if (subject == null) return '';
  let s = String(subject).trim();
  let prev;
  do {
    prev = s;
    s = s.replace(ADMIN_PREVIEW_SUBJECT_PREFIX_RE, '').trim();
  } while (s !== prev);
  return s;
}

function parseAdminBulkEmailFlags(body) {
  const dryRun = body.dryRun === true;
  const sendPreviewCopy = dryRun && body.sendPreviewCopy === true;
  const previewOnly = dryRun && sendPreviewCopy && body.previewOnly === true;
  if (body.previewOnly === true && !previewOnly) {
    return {
      ok: false,
      error: 'previewOnly is only valid with dryRun and sendPreviewCopy (admin preview requests only)',
    };
  }
  return { ok: true, dryRun, sendPreviewCopy, previewOnly };
}

function buildBroadcastOutboundMessage(subjectTpl, textTpl, htmlTpl, vars, { forPreview = false } = {}) {
  const subjectRaw = applyBroadcastTemplate(subjectTpl, vars).trim();
  const subject = forPreview ? subjectRaw : stripAdminPreviewSubjectMarkers(subjectRaw);
  const text = applyBroadcastTemplate(textTpl, vars);
  const htmlRaw = htmlTpl.trim() ? applyBroadcastTemplate(htmlTpl, vars) : '';
  const html = htmlRaw.trim() ? htmlRaw : plainTextToBroadcastHtml(text);
  return { subject, text, html };
}

function plainTextToBroadcastHtml(text) {
  const esc = (s) =>
    String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  return `<!DOCTYPE html><html><body style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;line-height:1.55;padding:20px;color:#1e293b;">${esc(
    text
  ).replace(/\r\n/g, '\n').split('\n').join('<br/>')}</body></html>`;
}

function escapeAdminPreviewHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/"/g, '&quot;');
}

/** @typedef {{ email: string, username?: string }} PreviewRecipientRow */

function normalizePreviewRecipientRows(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    let email = '';
    let username = '';
    if (typeof item === 'string') {
      email = normalizeEmail(item);
    } else if (item && typeof item === 'object') {
      email = normalizeEmail(item.email);
      username = item.username != null ? String(item.username).trim() : '';
    }
    if (!email || !isLikelyRealEmail(email) || seen.has(email)) continue;
    seen.add(email);
    out.push({ email, username: username || 'there' });
  }
  return out;
}

function formatPreviewRecipientListText(recipients, { maxShow = 120 } = {}) {
  const rows = normalizePreviewRecipientRows(recipients);
  if (!rows.length) return 'No deliverable recipients.';
  const shown = rows.slice(0, maxShow);
  const lines = shown.map((r) => `- ${r.username} <${r.email}>`);
  if (rows.length > maxShow) lines.push(`… and ${rows.length - maxShow} more`);
  return `Would send to ${rows.length} recipient(s):\n\n${lines.join('\n')}`;
}

function formatPreviewRecipientListHtml(recipients, { maxShow = 120 } = {}) {
  const rows = normalizePreviewRecipientRows(recipients);
  if (!rows.length) {
    return '<p style="margin:0;font-size:14px;color:#92400e;">No deliverable recipients.</p>';
  }
  const shown = rows.slice(0, maxShow);
  let html =
    `<p style="margin:0 0 8px;font-weight:700;font-size:14px;color:#92400e;">Would send to ${rows.length} recipient(s):</p>` +
    `<ul style="margin:0;padding-left:1.2em;font-size:13px;line-height:1.45;color:#78350f;max-height:320px;overflow-y:auto;">`;
  for (const r of shown) {
    html += `<li><strong>${escapeAdminPreviewHtml(r.username)}</strong> &lt;${escapeAdminPreviewHtml(r.email)}&gt;</li>`;
  }
  if (rows.length > maxShow) {
    html += `<li>… and ${rows.length - maxShow} more</li>`;
  }
  html += '</ul>';
  return html;
}

async function sendAdminTemplatePreviewEmail(
  env,
  gate,
  {
    subjectTpl,
    textTpl,
    htmlTpl,
    recipients,
    previewKind,
    subjectPrefix,
    bodyIntro,
  }
) {
  const prevSubject = applyBroadcastTemplate(subjectTpl, {
    username: gate.adminUsername,
    email: gate.adminEmail,
  });
  const prevTextBody = applyBroadcastTemplate(textTpl, {
    username: gate.adminUsername,
    email: gate.adminEmail,
  });
  const prevHtmlRaw = htmlTpl.trim()
    ? applyBroadcastTemplate(htmlTpl, {
        username: gate.adminUsername,
        email: gate.adminEmail,
      })
    : '';
  const prevHtml = prevHtmlRaw.trim() ? prevHtmlRaw : plainTextToBroadcastHtml(prevTextBody);
  const listText = formatPreviewRecipientListText(recipients);
  const listHtml = formatPreviewRecipientListHtml(recipients);
  const intro =
    bodyIntro ||
    'This is a preview for the administrator only. {{username}} and {{email}} below use YOUR account so you can proofread. Each real recipient gets their own values.';
  const previewBannerText = `${intro}\n\n${listText}\n\n---\n\nSample message:\n\n`;
  const previewText = previewBannerText + prevTextBody;
  const previewHtml =
    `<div style="background:#fef3c7;border-left:4px solid #d97706;padding:12px 14px;margin:0 0 18px 0;font-size:14px;line-height:1.5;color:#92400e;font-family:system-ui,sans-serif;">` +
    `<strong>${escapeAdminPreviewHtml(previewKind)} preview</strong> — only you were sent this copy. Placeholders use <strong>your</strong> username and email; each user would see their own.</div>` +
    `<div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;padding:12px 14px;margin:0 0 18px 0;font-family:system-ui,sans-serif;">${listHtml}</div>` +
    prevHtml;
  await dispatchTransactionalEmail(env, {
    to: gate.adminEmail,
    subject: `${subjectPrefix} ${prevSubject}`,
    html: previewHtml,
    text: previewText,
    fromAddr: ADMIN_BROADCAST_FROM_EMAIL,
    fromName: ADMIN_BROADCAST_FROM_NAME,
  });
}

async function sendAdminRecipientListPreviewEmail(env, gate, { recipients, previewKind, subjectPrefix, bodyIntro }) {
  const listText = formatPreviewRecipientListText(recipients);
  const listHtml = formatPreviewRecipientListHtml(recipients);
  const rows = normalizePreviewRecipientRows(recipients);
  const intro = bodyIntro || 'This is a preview for the administrator only.';
  const text = `${intro}\n\n${listText}`;
  const html =
    `<div style="background:#fef3c7;border-left:4px solid #d97706;padding:12px 14px;margin:0 0 18px 0;font-size:14px;line-height:1.5;color:#92400e;font-family:system-ui,sans-serif;">` +
    `<strong>${escapeAdminPreviewHtml(previewKind)} preview</strong> — ${escapeAdminPreviewHtml(intro)}</div>` +
    `<div style="background:#fffbeb;border:1px solid #fcd34d;border-radius:10px;padding:12px 14px;margin:0;font-family:system-ui,sans-serif;">${listHtml}</div>`;
  await dispatchTransactionalEmail(env, {
    to: gate.adminEmail,
    subject: `${subjectPrefix} ${rows.length} recipient(s)`,
    html,
    text,
    fromAddr: ADMIN_BROADCAST_FROM_EMAIL,
    fromName: ADMIN_BROADCAST_FROM_NAME,
  });
}

async function assertAdminBroadcastSession(env, sessionId) {
  if (!sessionId) {
    return { ok: false, status: 401, error: 'Not authenticated' };
  }
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const userRes = await session.fetch(new Request('http://do/getUserId', { method: 'GET' }));
  const userResult = await userRes.json();
  const userId = userResult.userId;
  if (!userId) {
    return { ok: false, status: 401, error: 'Invalid session' };
  }
  const userAccount = env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(userId));
  const dataRes = await userAccount.fetch(new Request('http://do/getData', { method: 'GET' }));
  const row = await dataRes.json();
  const em = row && row.email ? normalizeEmail(row.email) : '';
  if (em !== normalizeEmail(ADMIN_BROADCAST_ACCOUNT_EMAIL)) {
    return { ok: false, status: 403, error: 'Forbidden' };
  }
  return {
    ok: true,
    adminEmail: em,
    adminUsername: row && row.username ? String(row.username) : 'there',
    adminUserId: userId,
  };
}

/** Normalize DurableObjectNamespace.list() shapes across runtime versions. */
function parseDoNamespaceListPage(listResult) {
  if (!listResult || typeof listResult !== 'object') {
    return { objects: [], cursor: null };
  }
  let objects = listResult.objects;
  if (!Array.isArray(objects) && Array.isArray(listResult.instances)) {
    objects = listResult.instances;
  }
  if (!Array.isArray(objects)) {
    objects = [];
  }
  const cursor =
    listResult.cursor ??
    listResult.nextCursor ??
    listResult.nextContinuationToken ??
    (typeof listResult.continuationToken === 'string' ? listResult.continuationToken : null);
  return { objects, cursor: cursor != null && String(cursor).trim() ? String(cursor).trim() : null };
}

/** Resolve a stub from a DurableObjectNamespace.list() entry (prefers name when present). */
function userAccountStubFromListEntry(env, obj) {
  if (!obj || typeof obj !== 'object') return null;
  const name = obj.name != null ? String(obj.name).trim() : '';
  if (name) {
    if (/^user_\d+$/i.test(name) || name.startsWith('sess_')) {
      try {
        return env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(name));
      } catch {
        /* fall through */
      }
    }
    if (typeof env.USER_ACCOUNT.getByName === 'function') {
      try {
        return env.USER_ACCOUNT.getByName(name);
      } catch {
        /* fall through to id */
      }
    }
  }
  if (obj.id != null) {
    try {
      return env.USER_ACCOUNT.get(obj.id);
    } catch {
      try {
        const sid = typeof obj.id === 'string' ? obj.id.trim() : String(obj.id).trim();
        if (sid && typeof env.USER_ACCOUNT.idFromString === 'function') {
          const idObj = env.USER_ACCOUNT.idFromString(sid);
          return env.USER_ACCOUNT.get(idObj);
        }
      } catch {
        return null;
      }
    }
  }
  return null;
}

/**
 * Enumerate UserAccount stubs for admin broadcast. Prefers DurableObjectNamespace.list() when the
 * runtime exposes it; otherwise pages through UsernameRegistry (`username:*` → userId), which
 * covers all accounts that have a reserved username (including after backfill on login).
 */
async function listUserAccountStubsForBroadcast(env, pageSize, listCursor) {
  if (typeof env.USER_ACCOUNT.list === 'function') {
    try {
      const listResult = await env.USER_ACCOUNT.list({
        limit: pageSize,
        ...(listCursor ? { cursor: listCursor } : {}),
      });
      const { objects, cursor } = parseDoNamespaceListPage(listResult);
      const stubs = [];
      for (const obj of objects) {
        const st = userAccountStubFromListEntry(env, obj);
        if (st) stubs.push(st);
      }
      return { stubs, nextListCursor: cursor, listError: null };
    } catch (e) {
      return { stubs: [], nextListCursor: null, listError: e };
    }
  }

  const registry = env.USERNAME_REGISTRY.get(env.USERNAME_REGISTRY.idFromName('global'));
  try {
    const res = await registry.fetch(
      new Request('http://do/listUserIdsPage', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          limit: pageSize,
          ...(listCursor ? { startAfter: listCursor } : {}),
        }),
      })
    );
    const txt = await res.text();
    if (!res.ok) {
      return {
        stubs: [],
        nextListCursor: null,
        listError: new Error(`Username registry list failed (${res.status}): ${txt.slice(0, 280)}`),
      };
    }
    let data = {};
    try {
      data = txt ? JSON.parse(txt) : {};
    } catch (parseErr) {
      return {
        stubs: [],
        nextListCursor: null,
        listError: new Error(`Username registry returned invalid JSON: ${txt.slice(0, 200)}`),
      };
    }
    if (data.error && typeof data.error === 'string') {
      return {
        stubs: [],
        nextListCursor: null,
        listError: new Error(data.error),
      };
    }
    const userIds = Array.isArray(data.userIds) ? data.userIds : [];
    const stubs = [];
    for (const uid of userIds) {
      if (!uid) continue;
      stubs.push(userAccountStubFromUserId(env, uid));
    }
    return { stubs, nextListCursor: data.nextListCursor || null, listError: null };
  } catch (e) {
    return { stubs: [], nextListCursor: null, listError: e };
  }
}

async function handleAdminBroadcastEmail(request, env, corsHeaders) {
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const subjectTpl = body.subject != null ? String(body.subject).trim() : '';
  const textTpl = body.text != null ? String(body.text).trim() : '';
  const htmlTpl = body.html != null ? String(body.html) : '';

  if (!subjectTpl || !textTpl) {
    return new Response(JSON.stringify({ error: 'subject and text are required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const bulkFlags = parseAdminBulkEmailFlags(body);
  if (!bulkFlags.ok) {
    return new Response(JSON.stringify({ error: bulkFlags.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const { dryRun, sendPreviewCopy, previewOnly } = bulkFlags;
  const listCursor = typeof body.listCursor === 'string' && body.listCursor.trim() ? body.listCursor.trim() : undefined;
  const pageSize = Math.min(60, Math.max(1, parseInt(String(body.pageSize || '35'), 10) || 35));

  if (previewOnly) {
    const recipients = normalizePreviewRecipientRows(body.recipients);
    if (!recipients.length) {
      return new Response(JSON.stringify({ error: 'Provide recipients for preview (recipients array)' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    let previewEmailSent = false;
    let previewEmailError = null;
    try {
      await sendAdminTemplatePreviewEmail(env, gate, {
        subjectTpl,
        textTpl,
        htmlTpl,
        recipients,
        previewKind: 'Broadcast',
        subjectPrefix: '[Broadcast preview]',
      });
      previewEmailSent = true;
    } catch (err) {
      const w = summarizeEmailSendError(err);
      previewEmailError = w.hint || w.message || String(err?.message || err);
    }
    return new Response(
      JSON.stringify({
        success: true,
        dryRun: true,
        previewOnly: true,
        previewEmailSent,
        previewEmailError,
        recipientCount: recipients.length,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  let previewEmailSent = false;
  let previewEmailError = null;

  const { stubs, nextListCursor: nextCursor, listError } = await listUserAccountStubsForBroadcast(
    env,
    pageSize,
    listCursor
  );
  if (listError) {
    console.error('broadcast account list failed', listError?.message || listError);
    return new Response(
      JSON.stringify({ error: 'Could not list user accounts: ' + (listError?.message || String(listError)) }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  const hasMore = Boolean(nextCursor);

  const summary = {
    success: true,
    dryRun,
    from: ADMIN_BROADCAST_FROM_EMAIL,
    processedObjects: 0,
    sent: 0,
    skipped: 0,
    failed: [],
    dryRunEmails: [],
    dryRunRecipients: [],
    nextListCursor: nextCursor,
    hasMore,
    previewEmailSent,
    previewEmailError,
  };

  for (const stub of stubs) {
    summary.processedObjects++;
    if (!stub) {
      summary.skipped++;
      continue;
    }
    let row;
    try {
      const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
      row = await dataRes.json();
    } catch (e) {
      summary.skipped++;
      continue;
    }
    if (!row || !row.email) {
      summary.skipped++;
      continue;
    }
    const to = normalizeEmail(row.email);
    if (!isLikelyRealEmail(to)) {
      summary.skipped++;
      continue;
    }
    if (!hasConfirmedEmailForProductMail(row)) {
      summary.skipped++;
      continue;
    }

    const username = row.username || 'there';

    if (dryRun) {
      summary.dryRunEmails.push(to);
      summary.dryRunRecipients.push({ email: to, username });
      continue;
    }

    const outbound = buildBroadcastOutboundMessage(subjectTpl, textTpl, htmlTpl, { username, email: to });
    if (!outbound.subject) {
      summary.failed.push({
        email: to,
        error: 'Subject is empty (remove preview/test prefixes from the subject line)',
      });
      continue;
    }

    try {
      await dispatchTransactionalEmail(env, {
        to,
        subject: outbound.subject,
        html: outbound.html,
        text: outbound.text,
        fromAddr: ADMIN_BROADCAST_FROM_EMAIL,
        fromName: ADMIN_BROADCAST_FROM_NAME,
      });
      summary.sent++;
    } catch (err) {
      const w = summarizeEmailSendError(err);
      summary.failed.push({ email: to, error: w.hint || w.message });
    }
  }

  return new Response(JSON.stringify(summary), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Every account with a deliverable-looking email on file (no verified-email requirement). Each send is one separate email to one recipient (no BCC / bulk To). */
async function handleAdminResendWelcomeBulk(request, env, corsHeaders) {
  let body = {};
  try {
    const raw = await request.text();
    if (raw && String(raw).trim()) body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const bulkFlags = parseAdminBulkEmailFlags(body);
  if (!bulkFlags.ok) {
    return new Response(JSON.stringify({ error: bulkFlags.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const { dryRun, previewOnly } = bulkFlags;
  const listCursor =
    typeof body.listCursor === 'string' && body.listCursor.trim() ? body.listCursor.trim() : undefined;
  const pageSize = Math.min(60, Math.max(1, parseInt(String(body.pageSize || '35'), 10) || 35));

  if (previewOnly) {
    const recipients = normalizePreviewRecipientRows(body.recipients);
    if (!recipients.length) {
      return new Response(JSON.stringify({ error: 'Provide recipients for preview (recipients array)' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    let previewWelcomeSent = false;
    let previewWelcomeError = null;
    try {
      await sendAdminRecipientListPreviewEmail(env, gate, {
        recipients,
        previewKind: 'Welcome bulk',
        subjectPrefix: '[Welcome bulk preview]',
        bodyIntro:
          'Each person below would receive the standard welcome guide email (with their own username). A sample welcome message for your account follows in a separate email.',
      });
      previewWelcomeSent = true;
      try {
        await sendWelcomeGuideEmail(env, gate.adminEmail, gate.adminUsername, {
          fromAddr: ADMIN_BROADCAST_FROM_EMAIL,
          fromName: ADMIN_BROADCAST_FROM_NAME,
        });
      } catch (err) {
        const w = summarizeEmailSendError(err);
        previewWelcomeError = w.hint || w.message || String(err?.message || err);
      }
    } catch (err) {
      const w = summarizeEmailSendError(err);
      previewWelcomeError = w.hint || w.message || String(err?.message || err);
    }
    return new Response(
      JSON.stringify({
        success: true,
        dryRun: true,
        previewOnly: true,
        previewWelcomeSent,
        previewWelcomeError,
        recipientCount: recipients.length,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  let previewWelcomeSent = false;
  let previewWelcomeError = null;

  const { stubs, nextListCursor: nextCursor, listError } = await listUserAccountStubsForBroadcast(
    env,
    pageSize,
    listCursor
  );
  if (listError) {
    console.error('admin resend-welcome list failed', listError?.message || listError);
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Could not list user accounts: ' + (listError?.message || String(listError)),
        previewWelcomeSent,
        previewWelcomeError,
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  const hasMore = Boolean(nextCursor);

  const summary = {
    success: true,
    dryRun,
    action: 'resend-welcome',
    processedObjects: 0,
    sent: 0,
    skipped: 0,
    failed: [],
    dryRunEmails: [],
    dryRunRecipients: [],
    nextListCursor: nextCursor,
    hasMore,
    previewWelcomeSent,
    previewWelcomeError,
  };

  for (const stub of stubs) {
    summary.processedObjects++;
    if (!stub) {
      summary.skipped++;
      continue;
    }
    let row;
    try {
      const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
      row = await dataRes.json();
    } catch (e) {
      summary.skipped++;
      continue;
    }
    if (!row || !row.email) {
      summary.skipped++;
      continue;
    }
    const to = normalizeEmail(row.email);
    if (!isLikelyRealEmail(to)) {
      summary.skipped++;
      continue;
    }

    const username = row.username || 'there';

    if (dryRun) {
      summary.dryRunEmails.push(to);
      summary.dryRunRecipients.push({ email: to, username });
      continue;
    }

    try {
      // One Cloudflare / Resend API call per account — single recipient per message.
      await sendWelcomeGuideEmail(env, to, username);
      summary.sent++;
    } catch (err) {
      const w = summarizeEmailSendError(err);
      summary.failed.push({ email: to, error: w.hint || w.message });
    }
  }

  return new Response(JSON.stringify(summary), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** True when a UserAccount DO has a real saved profile (not an empty stub). */
function userAccountProfileExists(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.email != null && normalizeEmail(String(row.email))) return true;
  if (row.username != null && String(row.username).trim()) return true;
  if (row.passwordHash) return true;
  if (row.createdAt != null && Number(row.createdAt) > 0) return true;
  const games = row.games;
  if (games && typeof games === 'object') {
    const chess = games.chess;
    if (chess && typeof chess === 'object') {
      if (Number(chess.points) > 0) return true;
      const ach = chess.achievements;
      if (ach && typeof ach === 'object' && Object.keys(ach).length > 0) return true;
      const hist = chess.gameHistory;
      if (Array.isArray(hist) && hist.length > 0) return true;
    }
    const dungeon = games.dungeon;
    if (dungeon && typeof dungeon === 'object') {
      const slots = dungeon.saveSlots;
      if (slots && typeof slots === 'object' && Object.values(slots).some(Boolean)) return true;
    }
  }
  return false;
}

/** Resolve a UserAccount stub from a stored user id (named slot or legacy hex DO id). */
function userAccountStubFromUserId(env, userIdRaw) {
  const uid = userIdRaw != null ? String(userIdRaw).trim() : '';
  if (!uid || !env.USER_ACCOUNT) return null;
  if (/^user_\d+$/i.test(uid) || uid.startsWith('sess_')) {
    return env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(uid));
  }
  if (typeof env.USER_ACCOUNT.idFromString === 'function' && /^[0-9a-f]{64}$/i.test(uid)) {
    try {
      return env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromString(uid));
    } catch {
      /* fall through */
    }
  }
  try {
    return env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(uid));
  } catch {
    return null;
  }
}

function adminSportsDigestFields(row) {
  const prefs = normalizeSportsDigestPrefs(row?.emailPreferences?.sportsDigest);
  return {
    digestEnabled: prefs.enabled === true,
    digestTeamCount: prefs.teams.length,
    digestTeams: resolveDigestTeamDisplayRows(prefs.teams),
    digestFrequency: prefs.frequency,
    digestIncludeTopHeadlines: prefs.includeTopHeadlines === true,
    digestSubscribed: prefs.enabled === true && prefs.teams.length > 0,
    digestKvActive: false,
  };
}

function adminTrifangxDailyDigestFields(row) {
  const prefs = row?.emailPreferences || {};
  return {
    dailyChallengeDigestOn: prefs.dailyChallengeEmails === true,
    dailyChallengeDigestEligible: shouldReceiveDailyChallengeDigest(row),
    dailyChallengeDigestKv: false,
  };
}

/** Which apps have non-default saved data on this UserAccount profile. */
function adminAppUsageFields(row) {
  const games = row && typeof row.games === 'object' ? row.games : null;
  const classify = games && typeof games.classify === 'object' ? games.classify : null;
  const classifyTasks = Array.isArray(classify?.tasks) ? classify.tasks : [];
  const appClassifyTaskCount = classifyTasks.length;
  const appClassifyCompletedCount = classifyTasks.filter((t) => t && t.completed).length;
  const appClassifyBlockedCount = Array.isArray(classify?.blockedTimes) ? classify.blockedTimes.length : 0;
  const appClassifyVacationCount = Array.isArray(classify?.vacations) ? classify.vacations.length : 0;
  const appClassifyLastUpdated =
    classify?.lastUpdated != null && Number(classify.lastUpdated) > 0 ? Number(classify.lastUpdated) : null;
  const appClassify = appClassifyTaskCount > 0;

  const tether = row && typeof row.tether === 'object' ? row.tether : null;
  const appTetherProjectCount = Array.isArray(tether?.projectIds)
    ? tether.projectIds.filter((id) => String(id || '').trim()).length
    : 0;
  const appTetherInboxCount = Array.isArray(tether?.inboxTasks)
    ? tether.inboxTasks.length
    : Number(tether?.inboxTaskCount) || 0;
  const appTether = appTetherProjectCount > 0 || appTetherInboxCount > 0;

  const platter = row && typeof row.platter === 'object' ? row.platter : null;
  const appPlatterMenuCount = Array.isArray(platter?.menuIds)
    ? platter.menuIds.filter((id) => String(id || '').trim()).length
    : 0;
  const appPlatterHasActiveMenu = Boolean(
    platter && typeof platter.activeMenuId === 'string' && platter.activeMenuId.trim()
  );
  const appPlatter = appPlatterMenuCount > 0;

  const deck = games && typeof games.deck === 'object' ? games.deck : null;
  const deckList = Array.isArray(deck?.decks) ? deck.decks : [];
  const appDeckCount = deck && deck._redacted ? Number(deck.deckCount) || 0 : deckList.length;
  let appDeckCardCount = deck && deck._redacted ? Number(deck.cardCount) || 0 : 0;
  if (!(deck && deck._redacted)) {
    for (const entry of deckList) {
      if (!entry || typeof entry !== 'object') continue;
      appDeckCardCount += Array.isArray(entry.cards) ? entry.cards.length : 0;
      const stacks = Array.isArray(entry.stacks) ? entry.stacks : [];
      for (const stack of stacks) {
        appDeckCardCount += Array.isArray(stack?.cards) ? stack.cards.length : 0;
      }
    }
  }
  const appDeckLastUpdated =
    deck?.lastUpdated != null && Number(deck.lastUpdated) > 0 ? Number(deck.lastUpdated) : null;
  const appDeck = appDeckCount > 0;

  // Last sign-in and last change per app (recorded by the account since activity tracking began; Classify and Deck
  // also carry their own sync times).
  const activity = row && typeof row.activity === 'object' && row.activity ? row.activity : {};
  const stamps = activity.apps && typeof activity.apps === 'object' ? activity.apps : {};
  const latest = (...values) => {
    const nums = values.map(Number).filter((v) => Number.isFinite(v) && v > 0);
    return nums.length ? Math.max(...nums) : null;
  };
  const gs = row && typeof row.gamesSettings === 'object' && row.gamesSettings ? row.gamesSettings : null;
  const appAhrensGamesHasSettings = !!(
    gs &&
    (typeof gs.turnReminders === 'boolean' ||
      typeof gs.challengeEmails === 'boolean' ||
      typeof gs.tabAlerts === 'boolean' ||
      typeof gs.phonePush === 'boolean' ||
      Number.isFinite(Number(gs.reminderDays)) ||
      (typeof gs.replaySpeed === 'string' && gs.replaySpeed))
  );
  const appAhrensGamesLastSeen = latest(stamps.ahrensGames);
  const appAhrensGames = appAhrensGamesHasSettings || Number(appAhrensGamesLastSeen) > 0;

  const appLastChange = {
    classify: latest(stamps.classify, appClassifyLastUpdated),
    tether: latest(stamps.tether),
    platter: latest(stamps.platter),
    deck: latest(stamps.deck, appDeckLastUpdated),
    ahrensGames: appAhrensGamesLastSeen,
    link: null,
  };

  return {
    lastLoginAt: latest(activity.lastSeenAt, activity.lastLoginAt),
    appLastChange,
    appClassify,
    appClassifyTaskCount,
    appClassifyCompletedCount,
    appClassifyBlockedCount,
    appClassifyVacationCount,
    appClassifyLastUpdated,
    appTether,
    appTetherProjectCount,
    appTetherInboxCount,
    appPlatter,
    appPlatterMenuCount,
    appPlatterHasActiveMenu,
    appDeck,
    appDeckCount,
    appDeckCardCount,
    appDeckLastUpdated,
    appAhrensGames,
    appAhrensGamesHasSettings,
    appAhrensGamesLastSeen,
    appAhrensGamesTurnReminders: gs && typeof gs.turnReminders === 'boolean' ? gs.turnReminders : null,
    appAhrensGamesChallengeEmails: gs && typeof gs.challengeEmails === 'boolean' ? gs.challengeEmails : null,
    appLink: false,
    appLinkContactCount: 0,
    appLinkInteractionCount: 0,
    appLinkLastActivity: null,
    appDataCount:
      Number(appClassify) + Number(appTether) + Number(appPlatter) + Number(appDeck) + Number(appAhrensGames),
  };
}

function normalizeAdminUnixMs(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n < 1e12 ? Math.round(n * 1000) : Math.round(n);
}

async function loadLinkAppUsageByAhrensId(env) {
  const map = new Map();
  const byEmail = new Map();
  if (!env.LINK || typeof env.LINK.fetch !== 'function') return { byId: map, byEmail };
  try {
    const res = await env.LINK.fetch(
      new Request('https://internal/internal/admin/app-usage', {
        method: 'GET',
        headers: { 'X-Ahrens-Internal': 'chess-accounts' },
      })
    );
    if (!res.ok) {
      console.error('Link app-usage request failed', res.status);
      return { byId: map, byEmail };
    }
    const data = await res.json();
    const rowsById = data && typeof data.byAhrensUserId === 'object' ? data.byAhrensUserId : null;
    const rowsByEmail = data && typeof data.byEmail === 'object' ? data.byEmail : null;
    const ingest = (key, stats, target) => {
      if (!key || !stats || typeof stats !== 'object') return;
      const contactCount = Number(stats.contactCount) || 0;
      if (contactCount <= 0) return;
      const interactionCount = Number(stats.interactionCount) || 0;
      const lastActivity = normalizeAdminUnixMs(
        stats.lastInteractionAt || stats.lastContactUpdatedAt || stats.linkUserUpdatedAt
      );
      target.set(key, {
        appLink: true,
        appLinkContactCount: contactCount,
        appLinkInteractionCount: interactionCount,
        appLinkLastActivity: lastActivity,
        appLinkBound: true,
      });
    };
    if (rowsById) {
      for (const [keyRaw, stats] of Object.entries(rowsById)) {
        ingest(String(keyRaw || '').trim(), stats, map);
      }
    }
    if (rowsByEmail) {
      for (const [keyRaw, stats] of Object.entries(rowsByEmail)) {
        ingest(String(keyRaw || '').trim().toLowerCase(), stats, byEmail);
      }
    }
  } catch (error) {
    console.error('Link app-usage load failed', error?.message || error);
  }
  return { byId: map, byEmail };
}

// Most recent app data change across apps (filled after Link and D1-backed apps are merged in).
function finishAdminLastDataChange(acc) {
  let at = null;
  let app = null;
  for (const [name, value] of Object.entries(acc.appLastChange || {})) {
    const t = Number(value);
    if (Number.isFinite(t) && t > 0 && (!at || t > at)) {
      at = t;
      app = name;
    }
  }
  acc.lastDataChangeAt = at;
  acc.lastDataChangeApp = app;
}

// Deck and Tether now keep their data in D1: one query each for every account's latest change (Tether: inbox saves,
// which are the user's own; shared-project edits are credited through the account's own activity stamps).
async function enrichAdminAccountsAppActivity(env, accounts) {
  if (!Array.isArray(accounts) || !accounts.length) return;
  const deckAt = new Map();
  const tetherAt = new Map();
  await Promise.all([
    env.DECK_DB
      ? env.DECK_DB.prepare('SELECT user_id, MAX(COALESCE(last_updated, updated_at)) AS at FROM deck_user_data GROUP BY user_id')
        .all()
        .then(({ results }) => (results || []).forEach((r) => deckAt.set(String(r.user_id), Number(r.at) || null)))
        .catch((err) => console.warn('admin deck activity query failed', err?.message || err))
      : null,
    env.TETHER_DB
      ? env.TETHER_DB.prepare(
          'SELECT owner_user_id AS user_id, MAX(updated_at) AS at FROM tether_tasks WHERE project_id IS NULL AND owner_user_id IS NOT NULL GROUP BY owner_user_id'
        )
        .all()
        .then(({ results }) => (results || []).forEach((r) => tetherAt.set(String(r.user_id), Number(r.at) || null)))
        .catch((err) => console.warn('admin tether activity query failed', err?.message || err))
      : null,
  ]);
  for (const acc of accounts) {
    if (!acc || typeof acc !== 'object') continue;
    const ids = [acc.userId, acc.doUserId].map((v) => String(v || '').trim()).filter(Boolean);
    const pick = (map) => Math.max(0, ...ids.map((id) => Number(map.get(id)) || 0)) || null;
    const change = acc.appLastChange && typeof acc.appLastChange === 'object' ? acc.appLastChange : {};
    const best = (a, b) => (Number(a) > 0 && Number(b) > 0 ? Math.max(a, b) : Number(a) > 0 ? a : Number(b) > 0 ? b : null);
    change.deck = best(change.deck, pick(deckAt));
    change.tether = best(change.tether, pick(tetherAt));
    change.link = Number(acc.appLinkLastActivity) || null;
    acc.appLastChange = change;
    finishAdminLastDataChange(acc);
  }
}

function enrichAdminAccountsLinkUsage(accounts, linkUsage) {
  if (!Array.isArray(accounts) || !linkUsage) return;
  const byId = linkUsage.byId instanceof Map ? linkUsage.byId : new Map();
  const byEmail = linkUsage.byEmail instanceof Map ? linkUsage.byEmail : new Map();
  for (const acc of accounts) {
    if (!acc || typeof acc !== 'object') continue;
    const uid = (acc.userId || '').trim();
    const doUid = (acc.doUserId || '').trim();
    const email = (acc.email || '').trim().toLowerCase();
    const stats =
      (uid && byId.get(uid)) ||
      (doUid && byId.get(doUid)) ||
      (email && byEmail.get(email)) ||
      null;
    if (!stats) {
      acc.appLink = false;
      acc.appLinkContactCount = 0;
      acc.appLinkInteractionCount = 0;
      acc.appLinkLastActivity = null;
      acc.appLinkBound = false;
    } else {
      acc.appLink = !!stats.appLink;
      acc.appLinkContactCount = Number(stats.appLinkContactCount) || 0;
      acc.appLinkInteractionCount = Number(stats.appLinkInteractionCount) || 0;
      acc.appLinkLastActivity = stats.appLinkLastActivity || null;
      acc.appLinkBound = !!stats.appLinkBound;
    }
    acc.appDataCount =
      Number(!!acc.appClassify) +
      Number(!!acc.appTether) +
      Number(!!acc.appPlatter) +
      Number(!!acc.appDeck) +
      Number(!!acc.appLink);
  }
}

async function loadDailyChallengeDigestKvSubscriberIds(env) {
  const ids = new Set();
  if (!env.DAILY_DIGEST_KV) return ids;
  let cursor;
  for (;;) {
    const page = await env.DAILY_DIGEST_KV.list({
      prefix: 'sub:',
      limit: 1000,
      ...(cursor ? { cursor } : {}),
    });
    for (const { name } of page.keys) {
      if (name.startsWith('sub:')) ids.add(name.slice(4));
    }
    if (page.list_complete) break;
    cursor = page.cursor;
    if (!cursor) break;
  }
  return ids;
}

async function loadSportsDigestKvSubscriberIds(env) {
  const ids = new Set();
  if (!env.SPORTS_DIGEST_KV) return ids;
  let cursor;
  for (;;) {
    const page = await env.SPORTS_DIGEST_KV.list({
      prefix: 'sub:',
      limit: 1000,
      ...(cursor ? { cursor } : {}),
    });
    for (const { name } of page.keys) {
      if (name.startsWith('sub:')) ids.add(name.slice(4));
    }
    if (page.list_complete) break;
    cursor = page.cursor;
    if (!cursor) break;
  }
  return ids;
}

function enrichAdminAccountsDigestKv(accounts, sportsKvIds, dailyKvIds) {
  if (!Array.isArray(accounts)) return;
  for (const acc of accounts) {
    if (!acc || typeof acc !== 'object') continue;
    const uid = (acc.userId || '').trim();
    const doUid = (acc.doUserId || '').trim();
    const inSports = sportsKvIds && (sportsKvIds.has(uid) || (doUid ? sportsKvIds.has(doUid) : false));
    const inDaily =
      dailyKvIds && (dailyKvIds.has(uid) || (doUid ? dailyKvIds.has(doUid) : false));
    acc.digestKvActive = !!inSports;
    acc.dailyChallengeDigestKv = !!inDaily;
  }
}

function adminAccountRowFromProfile(row, opts) {
  if (!userAccountProfileExists(row)) return null;
  const lookupEmail =
    opts && opts.lookupEmail != null ? normalizeEmail(String(opts.lookupEmail)) : '';
  const slotHint =
    opts && opts.slotUserId != null ? String(opts.slotUserId).trim() : '';
  const emailRaw = row.email != null ? String(row.email) : '';
  let emailNorm = emailRaw ? normalizeEmail(emailRaw) : '';
  let legacyEmailInferred = false;
  if (!emailNorm && lookupEmail) {
    emailNorm = lookupEmail;
    legacyEmailInferred = true;
  }
  let ev = null;
  if (row.emailVerified === true) ev = true;
  else if (row.emailVerified === false) ev = false;
  else if (legacyEmailInferred) ev = null;
  const slotFromEmail = emailNorm ? generateUserId(emailNorm) : '';
  const slotFromHint = /^user_\d+$/i.test(slotHint) ? slotHint : '';
  const doUserId = row.userId != null ? String(row.userId).trim() : '';
  return {
    userId: slotFromEmail || slotFromHint || doUserId,
    doUserId,
    username: row.username != null ? String(row.username) : '',
    email: emailNorm,
    emailVerified: ev,
    legacyEmailInferred: legacyEmailInferred || undefined,
    ...adminTrifangxDailyDigestFields(row),
    ...adminSportsDigestFields(row),
    ...adminAppUsageFields(row),
  };
}

async function fetchAdminAccountByEmailSlot(env, normalizedEmail) {
  const emailNorm = normalizeEmail(normalizedEmail);
  if (!emailNorm) return null;
  const stub = userAccountStubFromUserId(env, generateUserId(emailNorm));
  if (!stub) return null;
  try {
    const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
    const row = await dataRes.json();
    return adminAccountRowFromProfile(row, { lookupEmail: emailNorm });
  } catch {
    return null;
  }
}

function normalizeAdminStubEntries(stubsOrEntries) {
  if (!Array.isArray(stubsOrEntries)) return [];
  return stubsOrEntries.map((item) => {
    if (item && typeof item === 'object' && item.stub) {
      return {
        stub: item.stub,
        slotUserId: item.slotUserId != null ? String(item.slotUserId).trim() : '',
      };
    }
    return { stub: item, slotUserId: '' };
  });
}

async function resolveAdminAccountRowsFromStubs(stubsOrEntries) {
  const entries = normalizeAdminStubEntries(stubsOrEntries);
  const accounts = [];
  let skippedMissingData = 0;
  const batch = 10;
  for (let i = 0; i < entries.length; i += batch) {
    const slice = entries.slice(i, i + batch);
    const rows = await Promise.all(
      slice.map(async ({ stub }) => {
        if (!stub) return null;
        try {
          const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
          return await dataRes.json();
        } catch {
          return null;
        }
      })
    );
    for (let j = 0; j < rows.length; j++) {
      const row = rows[j];
      const slotUserId = slice[j]?.slotUserId || '';
      const entry = adminAccountRowFromProfile(row, { slotUserId });
      if (!entry) {
        skippedMissingData++;
        continue;
      }
      accounts.push(entry);
    }
  }
  return { accounts, skippedMissingData };
}

function mergeAdminAccountRows(existing, incoming) {
  const byKey = new Map();
  function indexAccount(a) {
    if (!a || typeof a !== 'object') return;
    const keys = [
      (a.userId || '').trim().toLowerCase(),
      (a.email || '').trim().toLowerCase(),
      (a.doUserId || '').trim().toLowerCase(),
      (a.username || '').trim().toLowerCase(),
    ].filter(Boolean);
    let hit = null;
    for (const k of keys) {
      if (byKey.has(k)) {
        hit = byKey.get(k);
        break;
      }
    }
    if (hit) {
      Object.assign(hit, a);
      for (const k of keys) byKey.set(k, hit);
    } else {
      const primary = keys[0] || `row_${byKey.size}`;
      byKey.set(primary, a);
      for (const k of keys) byKey.set(k, a);
    }
  }
  for (const a of existing || []) indexAccount(a);
  for (const a of incoming || []) indexAccount(a);
  return Array.from(new Set(byKey.values()));
}

/** Walk the full username registry (not capped by a single admin list page). */
async function listAllRegistryUserIds(env) {
  if (!env.USERNAME_REGISTRY) return [];
  const registry = env.USERNAME_REGISTRY.get(env.USERNAME_REGISTRY.idFromName('global'));
  const userIds = [];
  const seen = new Set();
  let startAfter;
  for (let pages = 0; pages < 500; pages++) {
    let res;
    try {
      res = await registry.fetch(
        new Request('http://do/listUserIdsPage', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            limit: 100,
            ...(startAfter ? { startAfter } : {}),
          }),
        })
      );
    } catch {
      break;
    }
    const txt = await res.text();
    if (!res.ok) break;
    let data = {};
    try {
      data = txt ? JSON.parse(txt) : {};
    } catch {
      break;
    }
    if (data.error && typeof data.error === 'string') break;
    const batch = Array.isArray(data.userIds) ? data.userIds : [];
    for (const uid of batch) {
      const id = uid != null ? String(uid).trim() : '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      userIds.push(id);
    }
    if (!data.nextListCursor) break;
    startAfter = data.nextListCursor;
  }
  return userIds;
}

/** One-shot DO→D1 backfill when TETHER_D1_AUTO_BACKFILL=1 (cron). */
async function maybeAutoBackfillTetherD1(env) {
  if (!env.TETHER_DB) return;
  if (String(env.TETHER_D1_AUTO_BACKFILL || '') !== '1') return;
  try {
    await env.TETHER_DB.prepare(
      `CREATE TABLE IF NOT EXISTS tether_migration_meta (
         key TEXT PRIMARY KEY NOT NULL,
         value TEXT,
         updated_at INTEGER
       )`
    ).run();
    const row = await env.TETHER_DB.prepare(
      `SELECT value FROM tether_migration_meta WHERE key = 'auto_backfill_done'`
    ).first();
    if (row && String(row.value) === '1') return;

    const userIds = await listAllRegistryUserIds(env);
    let projectsOk = 0;
    let projectsFail = 0;
    for (const uid of userIds) {
      const r = await backfillUserTetherToD1(env, uid);
      projectsOk += Number(r.projectsOk) || 0;
      projectsFail += Number(r.projectsFail) || 0;
    }
    await env.TETHER_DB.prepare(
      `INSERT INTO tether_migration_meta (key, value, updated_at) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at`
    )
      .bind('auto_backfill_done', '1', Date.now())
      .run();
    console.log('[tether-d1] auto-backfill complete', {
      users: userIds.length,
      projectsOk,
      projectsFail,
    });
  } catch (err) {
    console.error('[tether-d1] auto-backfill failed', err?.message || err);
  }
}

async function resolveAdminAccountRowFromUserId(env, userIdRaw, opts = {}) {
  const uid = userIdRaw != null ? String(userIdRaw).trim() : '';
  if (!uid) return null;
  const stub = userAccountStubFromUserId(env, uid);
  if (!stub) return null;
  try {
    const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
    const row = await dataRes.json();
    const account = adminAccountRowFromProfile(row, {
      slotUserId: uid,
      lookupEmail: opts.lookupEmail,
    });
    if (account && (env.TETHER_DB || env.DECK_DB)) {
      try {
        const jobs = [];
        if (env.TETHER_DB) {
          jobs.push(d1CountProjectsForUser(env, uid), d1CountInboxTasksForUser(env, uid));
        } else {
          jobs.push(Promise.resolve(null), Promise.resolve(null));
        }
        if (env.DECK_DB) {
          jobs.push(d1CountDecksForUser(env, uid), d1CountCardsForUser(env, uid));
        } else {
          jobs.push(Promise.resolve(null), Promise.resolve(null));
        }
        const [projectCount, inboxCount, deckCount, cardCount] = await Promise.all(jobs);
        if (projectCount != null) {
          account.appTetherProjectCount = Math.max(Number(account.appTetherProjectCount) || 0, projectCount);
        }
        if (inboxCount != null) {
          account.appTetherInboxCount = Math.max(Number(account.appTetherInboxCount) || 0, inboxCount);
        }
        account.appTether = account.appTetherProjectCount > 0 || account.appTetherInboxCount > 0;
        if (deckCount != null) {
          account.appDeckCount = Math.max(Number(account.appDeckCount) || 0, deckCount);
        }
        if (cardCount != null) {
          account.appDeckCardCount = Math.max(Number(account.appDeckCardCount) || 0, cardCount);
        }
        account.appDeck = account.appDeckCount > 0;
      } catch {
        /* D1 counts are best-effort for admin */
      }
    }
    return account;
  } catch {
    return null;
  }
}

/** Merge registry + explicit email-slot lookups into a directory result. */
async function supplementAdminAccountRows(env, accounts, ensureEmails = []) {
  let rows = Array.isArray(accounts) ? accounts.slice() : [];
  const registryIds = await listAllRegistryUserIds(env);
  const batch = 10;
  for (let i = 0; i < registryIds.length; i += batch) {
    const slice = registryIds.slice(i, i + batch);
    const fetched = await Promise.all(slice.map((uid) => resolveAdminAccountRowFromUserId(env, uid)));
    for (const r of fetched) {
      if (r) rows = mergeAdminAccountRows(rows, [r]);
    }
  }
  const emailNorms = [
    ...new Set((ensureEmails || []).map((e) => normalizeEmail(e)).filter(Boolean)),
  ];
  for (const emailNorm of emailNorms) {
    const slotRow = await fetchAdminAccountByEmailSlot(env, emailNorm);
    if (slotRow) rows = mergeAdminAccountRows(rows, [slotRow]);
  }
  return rows;
}

/** Cursor for admin account directory: union of DO list, username registry, and digest KV `sub:` keys. */
function parseAdminAccountListCursor(raw) {
  const fresh = () => ({
    v: 3,
    do: { done: false, cursor: null },
    reg: { done: false, cursor: null },
    kv: { done: false, cursor: null },
    sports: { done: false, cursor: null },
  });
  if (!raw || !String(raw).trim()) return fresh();
  const s = String(raw).trim();
  try {
    const j = JSON.parse(s);
    if (j && j.v === 3 && j.do && j.reg && j.kv) {
      if (!j.sports) j.sports = { done: false, cursor: null };
      return j;
    }
    if (j && j.v === 2 && j.do && j.reg && j.kv) {
      j.v = 3;
      j.sports = { done: false, cursor: null };
      return j;
    }
  } catch {
    /* legacy: opaque DO list cursor from older deploys */
  }
  return {
    v: 3,
    do: { done: false, cursor: s },
    reg: { done: false, cursor: null },
    kv: { done: false, cursor: null },
    sports: { done: false, cursor: null },
  };
}

/**
 * Admin-only: enumerate UserAccount stubs from (1) DurableObjectNamespace.list, then (2) username
 * registry, then (3) DAILY_DIGEST_KV `sub:*` subscriber keys — so accounts missing from one source
 * still appear. Dedupes stubs within each response by Durable Object id string.
 */
async function listUserAccountStubsAdminUnified(env, pageSize, listCursorInput) {
  const state = parseAdminAccountListCursor(listCursorInput);
  if (typeof env.USER_ACCOUNT.list !== 'function') {
    state.do.done = true;
  }

  const stubs = [];
  const seenStubIds = new Set();

  function pushStub(st, slotUserId) {
    if (!st) return;
    let idStr = '';
    try {
      idStr = st.id != null && typeof st.id.toString === 'function' ? st.id.toString() : '';
    } catch {
      idStr = '';
    }
    if (idStr) {
      if (seenStubIds.has(idStr)) return;
      seenStubIds.add(idStr);
    }
    const hint = slotUserId != null ? String(slotUserId).trim() : '';
    stubs.push({ stub: st, slotUserId: hint });
  }

  try {
    while (stubs.length < pageSize) {
      const need = pageSize - stubs.length;

      if (!state.do.done && typeof env.USER_ACCOUNT.list === 'function') {
        const prevDoCursor = state.do.cursor;
        const listResult = await env.USER_ACCOUNT.list({
          limit: need,
          ...(state.do.cursor ? { cursor: state.do.cursor } : {}),
        });
        const { objects, cursor } = parseDoNamespaceListPage(listResult);
        for (const obj of objects) {
          if (stubs.length >= pageSize) break;
          const listName = obj && obj.name != null ? String(obj.name).trim() : '';
          pushStub(userAccountStubFromListEntry(env, obj), listName);
        }
        state.do.cursor = cursor;
        if (!cursor) state.do.done = true;
        else if (!objects.length && cursor === prevDoCursor) state.do.done = true;
        continue;
      }

      if (!state.reg.done) {
        if (!env.USERNAME_REGISTRY) {
          state.reg.done = true;
          continue;
        }
        const registry = env.USERNAME_REGISTRY.get(env.USERNAME_REGISTRY.idFromName('global'));
        const res = await registry.fetch(
          new Request('http://do/listUserIdsPage', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              limit: Math.min(100, need),
              ...(state.reg.cursor ? { startAfter: state.reg.cursor } : {}),
            }),
          })
        );
        const txt = await res.text();
        if (!res.ok) {
          state.reg.done = true;
          continue;
        }
        let data = {};
        try {
          data = txt ? JSON.parse(txt) : {};
        } catch {
          state.reg.done = true;
          continue;
        }
        if (data.error && typeof data.error === 'string') {
          state.reg.done = true;
          continue;
        }
        const userIds = Array.isArray(data.userIds) ? data.userIds : [];
        for (const uid of userIds) {
          if (stubs.length >= pageSize) break;
          if (!uid) continue;
          pushStub(userAccountStubFromUserId(env, uid), uid);
        }
        state.reg.cursor = data.nextListCursor || null;
        if (!data.nextListCursor) state.reg.done = true;
        continue;
      }

      if (!state.kv.done && env.DAILY_DIGEST_KV) {
        const listKv = await env.DAILY_DIGEST_KV.list({
          prefix: 'sub:',
          limit: Math.min(1000, need),
          ...(state.kv.cursor ? { cursor: state.kv.cursor } : {}),
        });
        for (const { name } of listKv.keys) {
          if (stubs.length >= pageSize) break;
          const uid = name.startsWith('sub:') ? name.slice(4) : '';
          if (!uid) continue;
          pushStub(userAccountStubFromUserId(env, uid), uid);
        }
        if (listKv.list_complete) {
          state.kv.done = true;
          state.kv.cursor = null;
        } else {
          state.kv.cursor = listKv.cursor || null;
        }
        continue;
      }

      if (!state.sports.done && env.SPORTS_DIGEST_KV) {
        const listKv = await env.SPORTS_DIGEST_KV.list({
          prefix: 'sub:',
          limit: Math.min(1000, need),
          ...(state.sports.cursor ? { cursor: state.sports.cursor } : {}),
        });
        for (const { name } of listKv.keys) {
          if (stubs.length >= pageSize) break;
          const uid = name.startsWith('sub:') ? name.slice(4) : '';
          if (!uid) continue;
          pushStub(userAccountStubFromUserId(env, uid), uid);
        }
        if (listKv.list_complete) {
          state.sports.done = true;
          state.sports.cursor = null;
        } else {
          state.sports.cursor = listKv.cursor || null;
        }
        continue;
      }

      state.kv.done = true;
      state.sports.done = true;
      break;
    }

    const allDone = state.do.done && state.reg.done && state.kv.done && state.sports.done;
    const nextListCursor = allDone ? null : JSON.stringify(state);
    return { stubs, nextListCursor, listError: null };
  } catch (e) {
    return { stubs: [], nextListCursor: null, listError: e };
  }
}

/**
 * Admin: page through all user accounts (same enumeration as broadcast) and return directory fields only.
 * Response rows omit passwords, tokens, and game payloads — only userId, username, email, emailVerified.
 * Set loadAll:true (default on first load) to walk every account stub before returning.
 */
async function handleAdminListAccounts(request, env, corsHeaders) {
  let body = {};
  try {
    const raw = await request.text();
    if (raw && String(raw).trim()) body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const listCursor =
    typeof body.listCursor === 'string' && body.listCursor.trim() ? body.listCursor.trim() : undefined;
  const loadAll = body.loadAll === true || (!listCursor && body.loadAll !== false);
  const ensureEmails = Array.isArray(body.ensureEmails)
    ? body.ensureEmails
        .filter((e) => typeof e === 'string')
        .map((e) => normalizeEmail(e))
        .filter(Boolean)
    : [];

  if (loadAll) {
    let stubs = [];
    let enumStoppedEarly = false;
    try {
      const enumerated = await enumerateAllUserAccountStubsForLeaderboard(env);
      stubs = enumerated.stubs;
      enumStoppedEarly = !!enumerated.stoppedEarly;
    } catch (listError) {
      console.error('admin list-accounts loadAll failed', listError?.message || listError);
      return new Response(
        JSON.stringify({
          success: false,
          error: 'Could not list user accounts: ' + (listError?.message || String(listError)),
        }),
        {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        }
      );
    }

    for (const emailNorm of ensureEmails) {
      stubs.push({
        stub: userAccountStubFromUserId(env, generateUserId(emailNorm)),
        slotUserId: generateUserId(emailNorm),
      });
    }

    const { accounts, skippedMissingData } = await resolveAdminAccountRowsFromStubs(stubs);
    const merged = await supplementAdminAccountRows(env, accounts, ensureEmails);
    const sportsKvIds = await loadSportsDigestKvSubscriberIds(env);
    const dailyKvIds = await loadDailyChallengeDigestKvSubscriberIds(env);
    enrichAdminAccountsDigestKv(merged, sportsKvIds, dailyKvIds);
    const linkUsageMap = await loadLinkAppUsageByAhrensId(env);
    enrichAdminAccountsLinkUsage(merged, linkUsageMap);
    await enrichAdminAccountsAppActivity(env, merged);
    await enrichAdminAccountsOnline(merged);

    return new Response(
      JSON.stringify({
        success: true,
        accounts: merged,
        nextListCursor: null,
        hasMore: false,
        loadAll: true,
        totalDiscovered: stubs.length,
        enumStoppedEarly,
        pageStubCount: stubs.length,
        skippedMissingData,
        registrySupplement: true,
        onlineCount: merged.filter((a) => a.online).length,
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const pageSize = Math.min(60, Math.max(1, parseInt(String(body.pageSize || '35'), 10) || 35));

  const { stubs, nextListCursor: nextCursor, listError } = await listUserAccountStubsAdminUnified(
    env,
    pageSize,
    listCursor
  );
  if (listError) {
    console.error('admin list-accounts failed', listError?.message || listError);
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Could not list user accounts: ' + (listError?.message || String(listError)),
      }),
      {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }

  const { accounts, skippedMissingData } = await resolveAdminAccountRowsFromStubs(stubs);
  const merged =
    ensureEmails.length > 0
      ? await supplementAdminAccountRows(env, accounts, ensureEmails)
      : accounts;
  const sportsKvIds = await loadSportsDigestKvSubscriberIds(env);
  const dailyKvIds = await loadDailyChallengeDigestKvSubscriberIds(env);
  enrichAdminAccountsDigestKv(merged, sportsKvIds, dailyKvIds);
  const linkUsageMap = await loadLinkAppUsageByAhrensId(env);
  enrichAdminAccountsLinkUsage(merged, linkUsageMap);
  await enrichAdminAccountsAppActivity(env, merged);
  await enrichAdminAccountsOnline(merged);

  return new Response(
    JSON.stringify({
      success: true,
      accounts: merged,
      nextListCursor: nextCursor || null,
      hasMore: Boolean(nextCursor),
      pageStubCount: stubs.length,
      onlineCount: merged.filter((a) => a.online).length,
      skippedMissingData,
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

/**
 * Stored inbox for an existing profile: trust signup-time data; do not block on disposable-domain list
 * or isLikelyRealEmail (stricter than login), so legacy and unusual TLDs still work for admin tools.
 */
function isEmailOnFileForAdminProfile(email) {
  const n = normalizeEmail(String(email || ''));
  if (!n) return false;
  if (!looksLikeEmailForLogin(n)) return false;
  return hasReasonableEmailShape(n);
}

/**
 * Resolve profile for admin per-user actions. Tries userId from the dashboard, then email→generateUserId,
 * and requires row.email to match the supplied email when both are sent (avoids wrong stub).
 */
async function resolveAdminUserTarget(env, body) {
  const userIdRaw = body.userId != null ? String(body.userId).trim() : '';
  const emailRaw = body.email != null ? String(body.email).trim() : '';
  const usernameRaw = body.username != null ? String(body.username).trim() : '';
  const emailNormWant = emailRaw ? normalizeEmail(emailRaw) : '';

  const tryIds = [];
  if (userIdRaw) tryIds.push(userIdRaw);
  if (emailNormWant) {
    const fromEmail = generateUserId(emailNormWant);
    if (!tryIds.includes(fromEmail)) tryIds.push(fromEmail);
  }
  if (usernameRaw && env.USERNAME_REGISTRY) {
    const normalizedUsernameKey = normalizeUsernameForIndex(usernameRaw);
    if (normalizedUsernameKey) {
      try {
        const usernameRegistry = env.USERNAME_REGISTRY.get(env.USERNAME_REGISTRY.idFromName('global'));
        const resolveRes = await usernameRegistry.fetch(
          new Request('http://do/resolve', {
            method: 'POST',
            body: JSON.stringify({ username: normalizedUsernameKey }),
          })
        );
        const resolveData = await resolveRes.json();
        if (resolveRes.ok && resolveData?.userId && !tryIds.includes(resolveData.userId)) {
          tryIds.push(String(resolveData.userId));
        }
      } catch {
        /* try other ids */
      }
    }
  }

  if (!tryIds.length) {
    return { ok: false, error: 'Provide userId, email, or username' };
  }

  let row = null;
  let matchedUserId = '';

  for (const uid of tryIds) {
    try {
      const stub = userAccountStubFromUserId(env, uid);
      if (!stub) continue;
      const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
      const candidate = await dataRes.json();
      if (!candidate || typeof candidate !== 'object') continue;
      const rowEmail = candidate.email != null ? normalizeEmail(String(candidate.email)) : '';
      if (emailNormWant && rowEmail && rowEmail !== emailNormWant) continue;
      row = candidate;
      matchedUserId = uid;
      break;
    } catch {
      /* try next id */
    }
  }

  if (!row || typeof row !== 'object') {
    return { ok: false, error: 'Account not found' };
  }

  const storedEmail = row.email != null ? normalizeEmail(String(row.email)) : '';
  const effectiveEmail = storedEmail || emailNormWant || '';
  if (!effectiveEmail) {
    return { ok: false, error: 'No email on file — pass the signup email so admin tools can target this legacy account' };
  }
  if (storedEmail && !isEmailOnFileForAdminProfile(storedEmail)) {
    return { ok: false, error: 'No valid email on file' };
  }

  const slotUserId =
    /^user_\d+$/i.test(matchedUserId) ? matchedUserId : emailNormWant ? generateUserId(emailNormWant) : matchedUserId;

  return {
    ok: true,
    userId: slotUserId,
    doUserId: row.userId != null ? String(row.userId).trim() : '',
    email: effectiveEmail,
    username: row.username != null ? String(row.username) : 'there',
    legacyEmailNotOnFile: !storedEmail && !!emailNormWant,
    emailVerified:
      row.emailVerified === true ? true : row.emailVerified === false ? false : null,
  };
}

/** Like resolveAdminUserTarget but allows userId-only lookup for read-only chess data. */
async function resolveAdminChessUserTarget(env, body) {
  const resolved = await resolveAdminUserTarget(env, body);
  if (resolved.ok) return resolved;

  const userIdRaw = body.userId != null ? String(body.userId).trim() : '';
  if (!userIdRaw) return resolved;

  const stub = userAccountStubFromUserId(env, userIdRaw);
  if (!stub) return resolved;

  try {
    const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
    const row = await dataRes.json();
    if (!row || typeof row !== 'object') return resolved;
    const storedEmail = row.email != null ? normalizeEmail(String(row.email)) : '';
    return {
      ok: true,
      userId: userIdRaw,
      doUserId: row.userId != null ? String(row.userId).trim() : '',
      email: storedEmail,
      username: row.username != null ? String(row.username) : 'there',
      legacyEmailNotOnFile: !storedEmail,
      emailVerified:
        row.emailVerified === true ? true : row.emailVerified === false ? false : null,
    };
  } catch {
    return resolved;
  }
}

/** Admin: load another account’s Ahrens Games history, open games, saves, and settings. */
async function handleAdminBoardGamesLoadForUser(request, env, corsHeaders) {
  let body = {};
  try {
    const raw = await request.text();
    if (raw && String(raw).trim()) body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const resolved = await resolveAdminChessUserTarget(env, body);
  if (!resolved.ok) {
    return new Response(JSON.stringify({ success: false, error: resolved.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userId = resolved.userId;
  let history = { items: [], stats: {} };
  let online = [];
  let saves = [];
  let introSeen = true;
  let settings = {};
  try {
    const [hist, live, saved] = await Promise.all([
      combinedHistory(env, userId),
      onlineGames(env, userId),
      savedGames(env, userId),
    ]);
    history = hist && typeof hist === 'object' ? hist : history;
    online = Array.isArray(live) ? live : [];
    saves = Array.isArray(saved?.saves) ? saved.saves : [];
    introSeen = saved?.introSeen !== false;
    settings = saved?.settings && typeof saved.settings === 'object' ? saved.settings : {};
  } catch (e) {
    return new Response(
      JSON.stringify({ success: false, error: e?.message || 'Could not load Ahrens Games data' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const stats = history.stats && typeof history.stats === 'object' ? history.stats : {};
  let played = 0;
  let wins = 0;
  let losses = 0;
  let ties = 0;
  const byGame = {};
  for (const [game, st] of Object.entries(stats)) {
    if (!st || typeof st !== 'object') continue;
    const p = Number(st.played) || 0;
    const w = Number(st.wins) || 0;
    const l = Number(st.losses) || 0;
    const t = Number(st.ties) || 0;
    byGame[game] = { played: p, wins: w, losses: l, ties: t };
    played += p;
    wins += w;
    losses += l;
    ties += t;
  }

  return new Response(
    JSON.stringify({
      success: true,
      userId,
      username: resolved.username,
      email: resolved.email || '',
      items: Array.isArray(history.items) ? history.items : [],
      stats: byGame,
      played,
      wins,
      losses,
      ties,
      onlineCount: online.length,
      online,
      saveCount: saves.length,
      introSeen,
      settings,
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

/** Admin: load another account’s TrifangX chess data (game history + summary stats). */
async function handleAdminChessLoadForUser(request, env, corsHeaders) {
  let body = {};
  try {
    const raw = await request.text();
    if (raw && String(raw).trim()) body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const resolved = await resolveAdminChessUserTarget(env, body);
  if (!resolved.ok) {
    return new Response(JSON.stringify({ success: false, error: resolved.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const stub = userAccountStubFromUserId(env, resolved.userId);
  if (!stub) {
    return new Response(JSON.stringify({ success: false, error: 'Account not found' }), {
      status: 404,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let chessData = {};
  try {
    const chessRes = await stub.fetch(new Request('http://do/getChessData', { method: 'GET' }));
    chessData = await chessRes.json();
    if (!chessData || typeof chessData !== 'object') chessData = {};
  } catch (e) {
    return new Response(
      JSON.stringify({ success: false, error: e?.message || 'Could not load chess data' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  const gameHistory = Array.isArray(chessData.gameHistory) ? chessData.gameHistory : [];
  const floorPs = playerStatsWithGameHistoryFloor(chessData);
  const games = playerGamesCountFromStats(floorPs);
  const points = leaderboardCareerPointsFromChess(chessData, games);

  return new Response(
    JSON.stringify({
      success: true,
      userId: resolved.userId,
      username: resolved.username,
      email: resolved.email || '',
      gameHistory,
      gameCount: gameHistory.length,
      points,
      playerStats: {
        wins: floorPs.wins,
        losses: floorPs.losses,
        draws: floorPs.draws,
      },
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

/**
 * Admin: mark an account’s email as verified without a token (clears pending verification fields).
 * Body: `{ "userId": "..." }` and/or `{ "email": "..." }` — if email is given, resolves userId via signup hash.
 */
async function handleAdminVerifyUserEmail(request, env, corsHeaders) {
  let body = {};
  try {
    const raw = await request.text();
    if (raw && String(raw).trim()) body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const resolved = await resolveAdminUserTarget(env, body);
  if (!resolved.ok) {
    return new Response(JSON.stringify({ success: false, error: resolved.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const stub = userAccountStubFromUserId(env, resolved.userId);
  if (!stub) {
    return new Response(JSON.stringify({ success: false, error: 'Account not found' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  let result;
  try {
    const doRes = await stub.fetch(
      new Request('http://do/adminForceVerifyEmail', {
        method: 'POST',
        body: JSON.stringify({ email: resolved.email }),
      })
    );
    result = await doRes.json();
  } catch (e) {
    return new Response(
      JSON.stringify({ success: false, error: e?.message || 'Could not reach account storage' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  if (!result || !result.success) {
    return new Response(
      JSON.stringify({
        success: false,
        error: (result && result.error) || 'Verification update failed',
      }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  await syncDailyDigestKvAfterAdminVerify(env, resolved);

  return new Response(JSON.stringify({ success: true, alreadyVerified: !!result.alreadyVerified }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function syncDailyDigestKvAfterAdminVerify(env, resolved) {
  if (!resolved?.userId) return;
  try {
    const stub = userAccountStubFromUserId(env, resolved.userId);
    if (!stub) return;
    const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
    const row = await dataRes.json();
    if (row && typeof row === 'object') {
      await syncDailyDigestKvSubscriber(env, resolved.userId, row);
    }
  } catch (e) {
    console.warn('syncDailyDigestKvSubscriber after admin verify failed:', e?.message || e);
  }
}

/**
 * Admin: run the same email checks as signup (real inbox, MX, no existing account).
 * Body: `{ "email": "someone@example.com" }`
 */
async function handleAdminCheckSignupEmail(request, env, corsHeaders) {
  let body = {};
  try {
    const raw = await request.text();
    if (raw && String(raw).trim()) body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const emailRaw = body.email != null ? String(body.email).trim() : '';
  if (!emailRaw) {
    return new Response(JSON.stringify({ success: false, error: 'email is required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const evalResult = await evaluateSignupEmailForCreate(env, emailRaw);
  const canSignup = !!evalResult.ok;

  return new Response(
    JSON.stringify({
      success: true,
      email: evalResult.normalizedEmail || normalizeEmail(emailRaw),
      userId: evalResult.userId || '',
      canSignup,
      accountExists: !!evalResult.accountExists,
      reclaimUnverified: !!evalResult.reclaimUnverified,
      accountUsername: evalResult.accountUsername || '',
      accountEmailVerified: evalResult.accountEmailVerified ?? null,
      legacyEmailNotOnFile: !!evalResult.legacyEmailNotOnFile,
      signupError: evalResult.signupError || null,
      steps: evalResult.steps || [],
      summary: canSignup
        ? evalResult.reclaimUnverified
          ? 'Unconfirmed signup exists — a new signup would replace it and send a fresh confirmation email.'
          : 'Signup would accept this email (username and password still required).'
        : evalResult.signupError || 'Signup would reject this email.',
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

/** Admin: permanently delete an account (no password). Body: `{ "userId": "..." }` and/or `{ "email": "..." }`. */
async function handleAdminDeleteUser(request, env, corsHeaders, executionCtx) {
  let body = {};
  try {
    const raw = await request.text();
    if (raw && String(raw).trim()) body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const resolved = await resolveAdminUserTarget(env, body);
  if (!resolved.ok) {
    return new Response(JSON.stringify({ success: false, error: resolved.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sendEmail = body.sendEmail === true;
  const del = await forceDeleteUserRecord(env, resolved, executionCtx, { sendEmail });
  if (!del.success) {
    return new Response(JSON.stringify({ success: false, error: del.error || 'Could not delete account' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(JSON.stringify({ success: true, userId: del.userId, email: del.email, username: del.username }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Admin: send the standard welcome guide to one address; From caleb@ahrenslabs.com (broadcast sender). */
async function handleAdminSendWelcomeToUser(request, env, corsHeaders) {
  let body = {};
  try {
    const raw = await request.text();
    if (raw && String(raw).trim()) body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const resolved = await resolveAdminUserTarget(env, body);
  if (!resolved.ok) {
    return new Response(JSON.stringify({ success: false, error: resolved.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  try {
    await sendWelcomeGuideEmail(env, resolved.email, resolved.username, {
      fromAddr: ADMIN_BROADCAST_FROM_EMAIL,
      fromName: ADMIN_BROADCAST_FROM_NAME,
    });
  } catch (err) {
    const w = summarizeEmailSendError(err);
    return new Response(
      JSON.stringify({ success: false, error: w.hint || w.message || String(err?.message || err) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/** Admin: one-off message to one user; From caleb@ahrenslabs.com. Supports {{username}} and {{email}}. */
async function handleAdminSendCustomEmailToUser(request, env, corsHeaders) {
  let body = {};
  try {
    const raw = await request.text();
    if (raw && String(raw).trim()) body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const resolved = await resolveAdminUserTarget(env, body);
  if (!resolved.ok) {
    return new Response(JSON.stringify({ success: false, error: resolved.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const subjectTpl = body.subject != null ? String(body.subject).trim() : '';
  const textTpl = body.text != null ? String(body.text).trim() : '';
  const htmlTpl = body.html != null ? String(body.html) : '';

  if (!subjectTpl || !textTpl) {
    return new Response(JSON.stringify({ error: 'subject and text are required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const outbound = buildBroadcastOutboundMessage(subjectTpl, textTpl, htmlTpl, {
    username: resolved.username,
    email: resolved.email,
  });
  if (!outbound.subject) {
    return new Response(
      JSON.stringify({
        success: false,
        error: 'Subject is empty (remove preview/test prefixes from the subject line)',
      }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    await dispatchTransactionalEmail(env, {
      to: resolved.email,
      subject: outbound.subject,
      html: outbound.html,
      text: outbound.text,
      fromAddr: ADMIN_BROADCAST_FROM_EMAIL,
      fromName: ADMIN_BROADCAST_FROM_NAME,
    });
  } catch (err) {
    const w = summarizeEmailSendError(err);
    return new Response(
      JSON.stringify({ success: false, error: w.hint || w.message || String(err?.message || err) }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  return new Response(JSON.stringify({ success: true }), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const ADMIN_GROUP_EMAIL_MAX_RECIPIENTS = 100;

/** Normalize `{ userId?, email?, username? }[]` or email strings from admin group send. */
function normalizeAdminGroupRecipientsInput(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    if (typeof item === 'string') {
      const em = normalizeEmail(item);
      if (!em || seen.has(em)) continue;
      seen.add(em);
      out.push({ email: em });
      continue;
    }
    if (!item || typeof item !== 'object') continue;
    const em = normalizeEmail(item.email || '');
    const userId = item.userId != null ? String(item.userId).trim() : '';
    const username = item.username != null ? String(item.username).trim() : '';
    const key = (em || userId || username).toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const entry = {};
    if (userId) entry.userId = userId;
    if (em) entry.email = em;
    if (username) entry.username = username;
    out.push(entry);
    if (out.length >= ADMIN_GROUP_EMAIL_MAX_RECIPIENTS) break;
  }
  return out;
}

/** Admin: same as custom email but to an explicit list of accounts (max 100). */
async function handleAdminSendEmailToGroup(request, env, corsHeaders) {
  let body = {};
  try {
    const raw = await request.text();
    if (raw && String(raw).trim()) body = JSON.parse(raw);
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid JSON body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const subjectTpl = body.subject != null ? String(body.subject).trim() : '';
  const textTpl = body.text != null ? String(body.text).trim() : '';
  const htmlTpl = body.html != null ? String(body.html) : '';
  const bulkFlags = parseAdminBulkEmailFlags(body);
  if (!bulkFlags.ok) {
    return new Response(JSON.stringify({ error: bulkFlags.error }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  const { dryRun, sendPreviewCopy } = bulkFlags;
  const recipients = normalizeAdminGroupRecipientsInput(body.recipients);

  if (!subjectTpl || !textTpl) {
    return new Response(JSON.stringify({ error: 'subject and text are required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (!recipients.length) {
    return new Response(JSON.stringify({ error: 'Provide at least one recipient (recipients array)' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let previewEmailSent = false;
  let previewEmailError = null;

  const summary = {
    success: true,
    dryRun,
    from: ADMIN_BROADCAST_FROM_EMAIL,
    recipientCount: recipients.length,
    sent: 0,
    skipped: 0,
    failed: [],
    dryRunEmails: [],
    dryRunRecipients: [],
    unresolved: [],
    previewEmailSent,
    previewEmailError,
  };

  for (const rec of recipients) {
    const resolved = await resolveAdminUserTarget(env, rec);
    if (!resolved.ok) {
      summary.unresolved.push({
        userId: rec.userId || '',
        email: rec.email || '',
        username: rec.username || '',
        error: resolved.error || 'Could not resolve account',
      });
      summary.skipped++;
      continue;
    }
    const to = resolved.email;
    if (!to || !isLikelyRealEmail(to)) {
      summary.skipped++;
      summary.unresolved.push({
        userId: resolved.userId || '',
        email: to || rec.email || '',
        error: 'No deliverable email on file',
      });
      continue;
    }

    const username = resolved.username || 'there';

    if (dryRun) {
      summary.dryRunEmails.push(to);
      summary.dryRunRecipients.push({ email: to, username });
      continue;
    }

    const outbound = buildBroadcastOutboundMessage(subjectTpl, textTpl, htmlTpl, { username, email: to });
    if (!outbound.subject) {
      summary.failed.push({
        email: to,
        error: 'Subject is empty (remove preview/test prefixes from the subject line)',
      });
      continue;
    }

    try {
      await dispatchTransactionalEmail(env, {
        to,
        subject: outbound.subject,
        html: outbound.html,
        text: outbound.text,
        fromAddr: ADMIN_BROADCAST_FROM_EMAIL,
        fromName: ADMIN_BROADCAST_FROM_NAME,
      });
      summary.sent++;
    } catch (err) {
      const w = summarizeEmailSendError(err);
      summary.failed.push({ email: to, error: w.hint || w.message });
    }
  }

  if (sendPreviewCopy) {
    try {
      await sendAdminTemplatePreviewEmail(env, gate, {
        subjectTpl,
        textTpl,
        htmlTpl,
        recipients: summary.dryRunRecipients,
        previewKind: 'Group email',
        subjectPrefix: '[Group preview]',
      });
      summary.previewEmailSent = true;
    } catch (err) {
      const w = summarizeEmailSendError(err);
      summary.previewEmailError = w.hint || w.message || String(err?.message || err);
    }
  }

  return new Response(JSON.stringify(summary), {
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

/**
 * Admin QA: known transactional / product email sample ids (single send or full pack).
 * Verification and password-reset samples use non-working tokens.
 */
const ADMIN_TEST_EMAIL_IDS = [
  'welcome_guide',
  'verification',
  'password_reset',
  'account_deleted',
  'daily_digest',
  'milestone_wins',
  'milestone_games',
  'milestone_points',
  'season_track_finale',
  'broadcast_from_sample',
  'transactional_plain',
];

async function executeAdminTestEmailById(env, gate, id) {
  const to = gate.adminEmail;
  const un = gate.adminUsername || 'Player';

  switch (id) {
    case 'welcome_guide':
      await sendWelcomeGuideEmail(env, to, un, {
        fromAddr: ADMIN_BROADCAST_FROM_EMAIL,
        fromName: ADMIN_BROADCAST_FROM_NAME,
      });
      return;
    case 'verification':
      await sendVerificationEmail(env, to, un, 'admin_preview_token_do_not_verify');
      return;
    case 'password_reset':
      await sendPasswordResetEmail(env, to, un, 'admin_preview_reset_do_not_use');
      return;
    case 'account_deleted':
      await sendAccountDeletedEmail(env, to, un);
      return;
    case 'daily_digest': {
      const digestDateStr = utcDateString(new Date());
      const digestIds = getDailyChallengeIdsForUtcDate(digestDateStr);
      await sendDailyDigestEmail(env, { email: to, username: un }, digestIds, {
        instant: true,
        digestDate: digestDateStr,
      });
      return;
    }
    case 'milestone_wins':
    case 'milestone_games':
    case 'milestone_points': {
      const base = siteMarketingBase(env);
      const chessUrl = `${base}/chess_engine.html`;
      let chessBlock = {};
      if (gate.adminUserId && env.USER_ACCOUNT) {
        try {
          const userAccount = env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(gate.adminUserId));
          const chessRes = await userAccount.fetch(new Request('http://do/getChessData', { method: 'GET' }));
          const raw = await chessRes.json();
          if (raw && typeof raw === 'object') chessBlock = raw;
        } catch {
          chessBlock = {};
        }
      }
      const snap = normalizeChessMilestoneEmailStats(chessStatsSnapshot(chessBlock));
      const spec =
        id === 'milestone_wins'
          ? { kind: 'wins', threshold: Math.max(1, snap.wins) }
          : id === 'milestone_games'
            ? { kind: 'games', threshold: Math.max(1, snap.games) }
            : { kind: 'points', threshold: Math.max(1, snap.points) };
      const p = buildChessMilestoneEmail({
        username: un,
        kind: spec.kind,
        threshold: spec.threshold,
        stats: snap,
        chessUrl,
      });
      await dispatchTransactionalEmail(env, { to, subject: `[Test] ${p.subject}`, html: p.html, text: p.text });
      return;
    }
    case 'season_track_finale': {
      const base = siteMarketingBase(env);
      const sid = utcChessSeasonIdNow();
      const p = buildSeasonTrackFinaleEmail({
        username: un,
        seasonId: sid,
        seasonBonusPoints: 4275,
        chessUrl: `${base}/chess_engine.html`,
        trackUrl: `${base}/chess-season-track.html`,
      });
      await dispatchTransactionalEmail(env, { to, subject: `[Test] ${p.subject}`, html: p.html, text: p.text });
      return;
    }
    case 'broadcast_from_sample': {
      const fromEsc = escapeHtmlEmail(ADMIN_BROADCAST_FROM_EMAIL);
      const nameEsc = escapeHtmlEmail(ADMIN_BROADCAST_FROM_NAME);
      await dispatchTransactionalEmail(env, {
        to,
        subject: '[Test] Broadcast From sample (admin)',
        html: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:linear-gradient(165deg,#312e81 0%,#0f172a 100%);">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" style="max-width:520px;background:#fff;border-radius:16px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,.35);">
<tr><td style="padding:22px 26px;background:linear-gradient(120deg,#818cf8,#c084fc);font-family:system-ui,sans-serif;">
<p style="margin:0;font-size:11px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#eef2ff;">Admin · broadcast sender</p>
<p style="margin:8px 0 0 0;font-size:20px;font-weight:900;color:#fff;line-height:1.2;">From line preview</p>
</td></tr>
<tr><td style="padding:24px 26px;font-family:system-ui,sans-serif;line-height:1.6;color:#334155;font-size:15px;">
<p style="margin:0 0 12px 0;">This uses the same <strong style="color:#0f172a;">From</strong> as admin broadcasts:</p>
<p style="margin:0 0 16px 0;padding:12px 14px;background:#f1f5f9;border-radius:10px;border-left:4px solid #6366f1;font-size:13px;word-break:break-all;"><code style="color:#4338ca;">${fromEsc}</code><br><span style="color:#64748b;">Display name:</span> <strong style="color:#0f172a;">${nameEsc}</strong></p>
<p style="margin:0 0 10px 0;">Real broadcasts merge <code style="background:#fef3c7;padding:2px 6px;border-radius:4px;color:#92400e;">{{username}}</code> and <code style="background:#fef3c7;padding:2px 6px;border-radius:4px;color:#92400e;">{{email}}</code> per recipient.</p>
<p style="margin:16px 0 0 0;font-size:13px;color:#94a3b8;font-style:italic;">Admin test pack — safe to delete.</p>
</td></tr></table></td></tr></table></body></html>`,
        text: `Broadcast From sample (same as bulk tools). From ${ADMIN_BROADCAST_FROM_EMAIL}. Admin test pack.`,
        fromAddr: ADMIN_BROADCAST_FROM_EMAIL,
        fromName: ADMIN_BROADCAST_FROM_NAME,
      });
      return;
    }
    case 'transactional_plain':
      await dispatchTransactionalEmail(env, {
        to,
        subject: '[Test] Default transactional sender',
        html: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"></head>
<body style="margin:0;padding:0;background:linear-gradient(160deg,#134e4a 0%,#0f172a 100%);">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:28px 12px;">
<table role="presentation" width="100%" style="max-width:480px;background:#fff;border-radius:16px;box-shadow:0 18px 44px rgba(0,0,0,.3);">
<tr><td style="padding:22px 24px;background:linear-gradient(135deg,#14b8a6,#0d9488);font-family:system-ui,sans-serif;">
<p style="margin:0;font-size:18px;font-weight:900;color:#fff;">Transactional path</p>
<p style="margin:6px 0 0 0;font-size:13px;color:#ccfbf1;">Default sender — no broadcast override</p>
</td></tr>
<tr><td style="padding:22px 24px;font-family:system-ui,sans-serif;font-size:15px;line-height:1.6;color:#334155;">
<p style="margin:0;">Uses the worker’s default transactional sender (same path as verification, reset, and digests). No <strong>From</strong> override.</p>
<p style="margin:14px 0 0 0;font-size:13px;color:#94a3b8;">Admin test pack.</p>
</td></tr></table></td></tr></table></body></html>`,
        text: 'Default transactional sender (no From override). Admin test pack.',
      });
      return;
    default:
      throw new Error(`Unknown test email type: ${id}`);
  }
}

async function handleAdminSendTestEmail(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const raw = body.type != null ? String(body.type).trim() : '';
  const id = raw.toLowerCase().replace(/-/g, '_');

  if (!id || !ADMIN_TEST_EMAIL_IDS.includes(id)) {
    return new Response(
      JSON.stringify({
        error: 'Missing or invalid type',
        validTypes: ADMIN_TEST_EMAIL_IDS,
      }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    await executeAdminTestEmailById(env, gate, id);
    return new Response(JSON.stringify({ success: true, id, to: gate.adminEmail }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    const w = summarizeEmailSendError(err);
    return new Response(
      JSON.stringify({
        success: false,
        id,
        error: w.hint || w.message || String(err?.message || err),
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
}

/**
 * Admin only: send one sample of each built-in transactional / product email type to the
 * authenticated broadcast admin’s address (for QA). Verification and password-reset links use
 * placeholder tokens and must not be used.
 */
async function handleAdminSendAllTestEmails(request, env, corsHeaders) {
  const sessionId = parseBearerToken(request.headers.get('Authorization'));
  const gate = await assertAdminBroadcastSession(env, sessionId);
  if (!gate.ok) {
    return new Response(JSON.stringify({ error: gate.error }), {
      status: gate.status,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const results = [];
  for (const id of ADMIN_TEST_EMAIL_IDS) {
    try {
      await executeAdminTestEmailById(env, gate, id);
      results.push({ id, ok: true });
    } catch (err) {
      const w = summarizeEmailSendError(err);
      results.push({
        id,
        ok: false,
        error: w.hint || w.message || String(err?.message || err),
      });
    }
  }

  const okN = results.filter((r) => r.ok).length;
  return new Response(
    JSON.stringify({
      success: okN === results.length,
      to: gate.adminEmail,
      sent: okN,
      total: results.length,
      results,
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

function verificationEmailOrigin(env) {
  return String(env.VERIFICATION_LINK_BASE || env.PUBLIC_SITE_BASE || 'https://ahrenslabs.com').replace(/\/$/, '');
}

function buildVerificationUrl(env, email, token) {
  const base = verificationEmailOrigin(env);
  const path = env.VERIFICATION_LANDING_PATH || '/account.html';
  const pathWithLeadingSlash = path.startsWith('/') ? path : `/${path}`;
  const q = new URLSearchParams({ verify: token, email });
  return `${base}${pathWithLeadingSlash}?${q.toString()}`;
}

async function sendVerificationEmail(env, email, username, token) {
  const verificationUrl = buildVerificationUrl(env, email, token);
  const safeName = String(username).replace(/[<>]/g, '');
  const safeNameHtml = escapeHtmlEmail(safeName);
  const subject = 'Confirm your Ahrens Labs email';
  const urlEsc = escapeHtmlEmail(verificationUrl);
  // Keep HTML simple — heavy gradients/marketing copy land in spam more often.
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#f8fafc;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr><td align="center" style="padding:28px 16px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:520px;background:#ffffff;border:1px solid #e2e8f0;border-radius:12px;">
        <tr>
          <td style="padding:24px 28px 8px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
            <p style="margin:0;font-size:13px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#0f766e;">Ahrens Labs</p>
            <p style="margin:12px 0 0 0;font-size:22px;font-weight:700;line-height:1.3;">Confirm your email</p>
          </td>
        </tr>
        <tr>
          <td style="padding:8px 28px 28px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
            <p style="margin:0 0 14px 0;font-size:16px;">Hi ${safeNameHtml},</p>
            <p style="margin:0 0 18px 0;font-size:15px;line-height:1.6;color:#334155;">Thanks for signing up. Confirm this email address to finish creating your account and sign in.</p>
            <p style="margin:0 0 22px 0;">
              <a href="${verificationUrl}" style="display:inline-block;padding:12px 22px;background:#0f766e;color:#ffffff !important;text-decoration:none;border-radius:8px;font-weight:700;font-size:15px;">Confirm email</a>
            </p>
            <p style="margin:0 0 6px 0;font-size:13px;color:#64748b;">Or paste this link into your browser:</p>
            <p style="margin:0;padding:10px 12px;background:#f1f5f9;border-radius:8px;word-break:break-all;font-size:12px;color:#475569;line-height:1.5;">${urlEsc}</p>
            <p style="margin:20px 0 0 0;font-size:12px;line-height:1.5;color:#94a3b8;">If you did not create this account, you can ignore this message.</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text = [
    `Hi ${safeName},`,
    '',
    'Thanks for creating an Ahrens Labs account.',
    'Open this link to confirm your email (required before you can sign in):',
    verificationUrl,
    '',
    'If you did not create this account, you can ignore this email.',
  ].join('\n');

  await dispatchTransactionalEmail(env, { to: email, subject, html, text });
}

/**
 * Resend signup confirmation for an unconfirmed account (password required).
 * Body: { email } or { username } plus { password }.
 */
async function handleResendVerification(request, env, corsHeaders) {
  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const password = body.password != null ? String(body.password) : '';
  const emailRaw = body.email != null ? String(body.email).trim() : '';
  const usernameRaw = body.username != null ? String(body.username).trim() : '';
  if (!password || (!emailRaw && !usernameRaw)) {
    return new Response(JSON.stringify({ error: 'Email (or username) and password are required' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let userId = '';
  let normalizedEmail = normalizeEmail(emailRaw);
  if (normalizedEmail) {
    userId = generateUserId(normalizedEmail);
  } else if (usernameRaw) {
    const usernameRegistry = env.USERNAME_REGISTRY.get(env.USERNAME_REGISTRY.idFromName('global'));
    const resolveRes = await usernameRegistry.fetch(
      new Request('http://do/resolve', {
        method: 'POST',
        body: JSON.stringify({ username: normalizeUsernameForIndex(usernameRaw) }),
      })
    );
    let resolved = null;
    try {
      resolved = await resolveRes.json();
    } catch {
      resolved = null;
    }
    if (!resolveRes.ok || !resolved?.userId) {
      return new Response(JSON.stringify({ error: 'Invalid credentials' }), {
        status: 401,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    userId = String(resolved.userId);
  }

  const userAccount = env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(userId));
  const dataRes = await userAccount.fetch(new Request('http://do/getData', { method: 'GET' }));
  const row = await dataRes.json();
  if (!userAccountProfileExists(row)) {
    return new Response(JSON.stringify({ error: 'Invalid credentials' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const authRes = await userAccount.fetch(
    new Request('http://do/authenticate', {
      method: 'POST',
      body: JSON.stringify({ password }),
    })
  );
  const auth = await authRes.json();
  if (!auth?.success) {
    return new Response(JSON.stringify({ error: 'Invalid credentials' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  if (row.emailVerified !== false) {
    return new Response(
      JSON.stringify({
        success: true,
        alreadyVerified: true,
        message: 'This account is already confirmed. You can sign in.',
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  normalizedEmail = normalizeEmail(row.email || normalizedEmail);
  const username = row.username || usernameRaw || 'there';
  if (!normalizedEmail || !isLikelyRealEmail(normalizedEmail)) {
    return new Response(JSON.stringify({ error: 'No valid email on this account' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const verificationToken = generateVerificationToken();
  await userAccount.fetch(
    new Request('http://do/setVerificationToken', {
      method: 'POST',
      body: JSON.stringify({ token: verificationToken }),
    })
  );

  try {
    await sendVerificationEmail(env, normalizedEmail, username, verificationToken);
  } catch (error) {
    const emailSendError = summarizeEmailSendError(error);
    console.error(
      'Failed to resend verification email:',
      emailSendError.code,
      emailSendError.message,
      emailSendError.hint || ''
    );
    return new Response(
      JSON.stringify({
        success: false,
        error: emailSendError.hint || emailSendError.message || 'Could not send confirmation email',
        emailSendError,
      }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  return new Response(
    JSON.stringify({
      success: true,
      message: 'Confirmation email sent. Check your inbox (and spam), then open the link.',
      email: normalizedEmail,
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

const CHESS_MILESTONE_WIN_THRESHOLDS = [1, 5, 10, 25, 50, 100, 250, 500];
const CHESS_MILESTONE_GAME_THRESHOLDS = [10, 25, 50, 100, 250, 500, 1000];
const CHESS_MILESTONE_POINT_THRESHOLDS = [1000, 5000, 10000, 20000, 50000, 100000];

/**
 * Coerce stats for milestone emails to match TrifangX `chessStatsSnapshot` / the
 * player stats under the board: games played = wins + losses + draws (no separate
 * games counter), points from `chess.points`.
 */
function normalizeChessMilestoneEmailStats(raw) {
  const wins = Math.max(0, Math.floor(Number(raw?.wins) || 0));
  const losses = Math.max(0, Math.floor(Number(raw?.losses) || 0));
  const draws = Math.max(0, Math.floor(Number(raw?.draws) || 0));
  const points = Math.max(0, Math.floor(Number(raw?.points) || 0));
  const games = wins + losses + draws;
  return { wins, losses, draws, games, points };
}

function buildChessMilestoneEmail({ username, kind, threshold, stats, chessUrl }) {
  const ns = normalizeChessMilestoneEmailStats(stats || {});
  const safeName = escapeHtmlEmail(username || 'there');
  const thresholdLabel = Number(threshold).toLocaleString();
  const winsLabel = Number(ns.wins).toLocaleString();
  const lossesLabel = Number(ns.losses).toLocaleString();
  const drawsLabel = Number(ns.draws).toLocaleString();
  const gamesLabel = Number(ns.games).toLocaleString();
  const pointsLabel = Number(ns.points).toLocaleString();
  const totalGames = ns.games;
  const effectiveWins = (ns.wins || 0) + 0.5 * (ns.draws || 0);
  const winRate = totalGames > 0 ? Math.round((effectiveWins / totalGames) * 100) : 0;
  const safeChessUrl = escapeHtmlEmail(chessUrl);

  const variants = {
    wins: {
      subject: `TrifangX milestone: ${thresholdLabel} career wins`,
      eyebrow: 'Win milestone unlocked',
      icon: '🏆',
      hero: `${thresholdLabel} Wins`,
      title: `Nice work, ${safeName}.`,
      lead: `You just reached <strong>${thresholdLabel} career wins</strong> against TrifangX.`,
      accent: '#22c55e',
      accentDark: '#15803d',
      glow: '#bbf7d0',
      textLine: `You reached ${thresholdLabel} career wins against TrifangX.`,
    },
    games: {
      subject: `TrifangX milestone: ${thresholdLabel} games played`,
      eyebrow: 'Games milestone unlocked',
      icon: '♟️',
      hero: `${thresholdLabel} Games`,
      title: `That is a lot of chess, ${safeName}.`,
      lead: `You have now played <strong>${thresholdLabel} games</strong> against TrifangX.`,
      accent: '#38bdf8',
      accentDark: '#0369a1',
      glow: '#bae6fd',
      textLine: `You reached ${thresholdLabel} games played against TrifangX.`,
    },
    points: {
      subject: `TrifangX milestone: ${thresholdLabel} points`,
      eyebrow: 'Points milestone unlocked',
      icon: '⚡',
      hero: `${thresholdLabel} Points`,
      title: `Your score keeps climbing, ${safeName}.`,
      lead: `You crossed <strong>${thresholdLabel} career points</strong> in TrifangX.`,
      accent: '#f59e0b',
      accentDark: '#b45309',
      glow: '#fde68a',
      textLine: `You reached ${thresholdLabel} career points in TrifangX.`,
    },
  };
  const v = variants[kind] || variants.points;
  const preheader = `${v.textLine} ${gamesLabel} games · ${pointsLabel} pts · ${winsLabel}W/${lossesLabel}L/${drawsLabel}D.`;
  const statCell = (label, value, color, rim) => `<td width="20%" style="padding:5px;">
    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:linear-gradient(180deg,#ffffff 0%,#f1f5f9 100%);border:1px solid #e2e8f0;border-radius:14px;border-left:4px solid ${rim};box-shadow:0 8px 22px rgba(15,23,42,.1);">
      <tr><td style="padding:12px 5px;text-align:center;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
        <div style="font-size:20px;font-weight:900;line-height:1;color:${color};">${value}</div>
        <div style="margin-top:5px;font-size:10px;font-weight:800;letter-spacing:.07em;text-transform:uppercase;color:#64748b;">${label}</div>
      </td></tr>
    </table>
  </td>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:linear-gradient(165deg,#020617 0%,#1e1b4b 40%,#0f172a 100%);">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtmlEmail(preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:transparent;">
    <tr>
      <td align="center" style="padding:28px 12px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:680px;width:100%;background:#f8fafc;border-radius:22px;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,.45),0 0 0 1px rgba(255,255,255,.06) inset;">
          <tr>
            <td style="background-image:linear-gradient(125deg,#020617 0%,#312e81 32%,#1d4ed8 58%,${v.accentDark} 100%);padding:36px 34px 32px 34px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#ffffff;">
              <div style="display:inline-block;padding:8px 14px;border-radius:999px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.2);color:${v.glow};font-size:12px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;">${escapeHtmlEmail(v.eyebrow)}</div>
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:20px;">
                <tr>
                  <td style="vertical-align:middle;">
                    <div style="font-size:44px;font-weight:900;line-height:1.05;margin:0;color:#ffffff;text-shadow:0 2px 22px rgba(0,0,0,.35),0 0 40px ${v.glow};">${escapeHtmlEmail(v.hero)}</div>
                    <div style="font-size:16px;line-height:1.55;color:#e0e7ff;margin-top:12px;font-weight:500;">Your TrifangX career just hit a new high — here is where the run stands by the numbers.</div>
                  </td>
                  <td width="88" align="right" style="vertical-align:middle;">
                    <div style="width:76px;height:76px;border-radius:22px;background:rgba(255,255,255,.12);border:1px solid rgba(255,255,255,.25);text-align:center;line-height:74px;font-size:40px;box-shadow:0 8px 28px rgba(0,0,0,.25);">${v.icon}</div>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:32px 34px 10px 34px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#172033;">
              <h1 style="margin:0 0 12px 0;font-size:27px;line-height:1.2;color:#0f172a;">${v.title}</h1>
              <p style="margin:0;font-size:17px;line-height:1.65;color:#475569;">${v.lead}</p>
            </td>
          </tr>
          <tr>
            <td style="padding:16px 22px 6px 22px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  ${statCell('Wins', winsLabel, '#16a34a', '#22c55e')}
                  ${statCell('Losses', lossesLabel, '#ef4444', '#fb7185')}
                  ${statCell('Draws', drawsLabel, '#7c3aed', '#c084fc')}
                  ${statCell('Games', gamesLabel, '#0284c7', '#22d3ee')}
                  ${statCell('Points', pointsLabel, '#d97706', '#fbbf24')}
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:10px 34px 6px 34px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:linear-gradient(135deg,#ffffff 0%,#f8fafc 100%);border:1px solid #e2e8f0;border-radius:16px;box-shadow:0 4px 16px rgba(15,23,42,.06);">
                <tr>
                  <td style="padding:18px 20px;">
                    <div style="font-size:13px;font-weight:800;color:#334155;margin-bottom:10px;">Win rate: <strong style="color:${v.accentDark};">${winRate}%</strong> <span style="font-weight:600;color:#64748b;">(${gamesLabel} games)</span></div>
                    <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0"><tr><td style="height:12px;background:#e2e8f0;border-radius:999px;overflow:hidden;"><div style="width:${Math.min(100, Math.max(0, winRate))}%;height:12px;background:linear-gradient(90deg,${v.accentDark},${v.accent});border-radius:999px;line-height:12px;font-size:0;">&nbsp;</div></td></tr></table>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:28px 34px 38px 34px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
              <a href="${safeChessUrl}" style="display:inline-block;background:linear-gradient(135deg,${v.accent} 0%,${v.accentDark} 100%);color:#ffffff !important;text-decoration:none;border-radius:999px;padding:16px 30px;font-weight:900;font-size:16px;box-shadow:0 10px 28px rgba(15,23,42,.25);">Play another game →</a>
              <p style="margin:18px 0 0 0;font-size:13px;line-height:1.55;color:#64748b;">Chase the next milestone, rack up achievements, and climb the <strong style="color:#0f766e;">leaderboards</strong>.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `Hi ${username || 'there'},`,
    '',
    v.textLine,
    `Record: ${winsLabel}W / ${lossesLabel}L / ${drawsLabel}D — ${gamesLabel} games, ${pointsLabel} pts.`,
    `Win rate: ${winRate}%.`,
    '',
    `Play another game: ${chessUrl}`,
  ].join('\n');

  return { subject: v.subject, html, text };
}

function formatSeasonIdForEmail(seasonId) {
  const q = parseSeasonQuarterWorker(seasonId);
  if (!q) return String(seasonId || '').trim() || 'this season';
  const y = q.startYear;
  const a = q.anchor;
  if (a === '11') return `Winter holiday ${y} (Nov–Jan)`;
  if (a === '02') return `Spring ${y} (Feb–Apr)`;
  if (a === '05') return `Summer ${y} (May–Jul)`;
  if (a === '08') return `Autumn ${y} (Aug–Oct)`;
  return String(seasonId || '').trim();
}

function buildSeasonTrackFinaleEmail({ username, seasonId, seasonBonusPoints, chessUrl, trackUrl }) {
  const safeName = escapeHtmlEmail(username || 'there');
  const seasonLabel = escapeHtmlEmail(formatSeasonIdForEmail(seasonId));
  const bonusLabel = Number(Math.max(0, Math.floor(Number(seasonBonusPoints) || 0))).toLocaleString();
  const safeChessUrl = escapeHtmlEmail(chessUrl);
  const safeTrackUrl = escapeHtmlEmail(trackUrl);
  const subject = `TrifangX season cleared — ${formatSeasonIdForEmail(seasonId)}`;
  const preheader = `You ran the table this month — rare cosmetics, leaderboard sparkle, and ${bonusLabel} bonus points to flex with.`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:linear-gradient(165deg,#042f2e 0%,#1e1b4b 45%,#0f172a 100%);">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtmlEmail(preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:transparent;">
    <tr>
      <td align="center" style="padding:28px 12px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:680px;width:100%;background:#f8fafc;border-radius:22px;overflow:hidden;box-shadow:0 24px 70px rgba(0,0,0,.45),0 0 0 1px rgba(255,255,255,.06) inset;">
          <tr>
            <td style="background-image:linear-gradient(125deg,#0f766e 0%,#4f46e5 48%,#6d28d9 100%);padding:36px 34px 32px 34px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#ffffff;">
              <div style="display:inline-block;padding:8px 14px;border-radius:999px;background:rgba(255,255,255,.14);border:1px solid rgba(255,255,255,.22);color:#fef9c3;font-size:12px;font-weight:800;letter-spacing:.1em;text-transform:uppercase;">Season track complete</div>
              <p style="margin:18px 0 0 0;font-size:34px;font-weight:900;line-height:1.1;color:#fff;text-shadow:0 2px 22px rgba(0,0,0,.35);">Congratulations, ${safeName}!</p>
              <p style="margin:14px 0 0 0;font-size:16px;line-height:1.55;color:#e0e7ff;font-weight:500;">You cleared <strong style="color:#fef08a;">all 10 challenges</strong> on the <strong style="color:#fff;">${seasonLabel}</strong> ladder — that puts you in rare company.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 30px 10px 30px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;font-size:15px;line-height:1.65;color:#334155;">
              <p style="margin:0 0 14px 0;">You unlocked the big finale bundle: showy <strong>boards and piece sets</strong>, a moody <strong>theme</strong>, and extras that make your moves feel louder. You also picked up <strong>titles and frames</strong> so your name can shine the way you want it to on the <strong style="color:#0f766e;">public leaderboard</strong>.</p>
              <p style="margin:0 0 14px 0;">On top of the bragging rights, you banked <strong style="color:#0f766e;">${escapeHtmlEmail(bonusLabel)}</strong> <strong>bonus points this season</strong> — stack that on your achievement score and watch the ranks react.</p>
              <p style="margin:0 0 18px 0;">Jump in, equip what you like, and give the ladder something to remember you by.</p>
            </td>
          </tr>
          <tr>
            <td align="center" style="padding:8px 30px 36px 30px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;">
              <a href="${safeChessUrl}" style="display:inline-block;margin:6px;background:linear-gradient(135deg,#14b8a6,#0d9488);color:#ffffff !important;text-decoration:none;border-radius:999px;padding:14px 26px;font-weight:900;font-size:15px;box-shadow:0 10px 28px rgba(15,118,110,.35);">Open TrifangX →</a>
              <a href="${safeTrackUrl}" style="display:inline-block;margin:6px;background:linear-gradient(135deg,#6366f1,#4f46e5);color:#ffffff !important;text-decoration:none;border-radius:999px;padding:14px 26px;font-weight:900;font-size:15px;box-shadow:0 10px 28px rgba(79,70,229,.35);">Season track page →</a>
              <p style="margin:20px 0 0 0;font-size:13px;line-height:1.55;color:#64748b;">Next month brings a brand-new climb — same heat, fresh rewards. Hope we see you at the top again.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `Hi ${username || 'there'},`,
    '',
    `You cleared every rung of the ${formatSeasonIdForEmail(seasonId)} season ladder — all 10 TrifangX season challenges. That is a rare finish.`,
    '',
    'You unlocked the finale bundle: exclusive boards, pieces, themes, and flair so you can stand out on the public leaderboard. You also piled on bonus points for the season — ',
    `${bonusLabel} extra — on top of what you earned from achievements, so your career score gets a serious bump.`,
    '',
    `Open TrifangX and equip what you like: ${chessUrl}`,
    `See the track and what is next: ${trackUrl}`,
    '',
    'A new ladder opens next month if you want another shot at the spotlight.',
  ].join('\n');

  return { subject, html, text };
}

/** Public site URL for links in transactional email (same as marketing/welcome). */
function sitePublicBase(env) {
  return siteMarketingBase(env);
}

// Game objects (Durable Objects in this same Worker) send turn reminders through these; see game-reminders.js.
globalThis.__ahrensMail = {
  send: (env, msg) => dispatchTransactionalEmail(env, msg),
  site: (env) => sitePublicBase(env),
  games: (env) => gamesPublicBase(env),
  esc: (s) => escapeHtmlEmail(s),
  real: (email) => isLikelyRealEmail(email),
};

/** Ahrens Games lives on its own domain; game pages sit at its root and the lobby is "/". */
function gamesPublicBase(env) {
  return String(env.GAMES_SITE_BASE || 'https://ahrensgames.com').replace(/\/$/, '');
}

/** Links in product/marketing emails (welcome, challenge emails). Defaults to ahrenslabs.com. */
function siteMarketingBase(env) {
  return String(env.PUBLIC_SITE_BASE || 'https://ahrenslabs.com').replace(/\/$/, '');
}

/**
 * Deep-merge chess `stats` so a partial incoming payload (e.g. only lifetimeStats)
 * cannot replace the whole `stats` object and drop `playerStats` (or vice versa).
 */
function mergeChessStatsForSync(prevStats, incomingStats, fullReplace) {
  const base = prevStats && typeof prevStats === 'object' && !Array.isArray(prevStats) ? prevStats : {};
  const inc = incomingStats && typeof incomingStats === 'object' && !Array.isArray(incomingStats) ? incomingStats : {};
  const incPs = inc.playerStats && typeof inc.playerStats === 'object' ? inc.playerStats : {};
  const incLt = inc.lifetimeStats && typeof inc.lifetimeStats === 'object' ? inc.lifetimeStats : {};
  if (fullReplace) {
    return {
      playerStats: {
        wins: Math.max(0, Math.floor(Number(incPs.wins) || 0)),
        losses: Math.max(0, Math.floor(Number(incPs.losses) || 0)),
        draws: Math.max(0, Math.floor(Number(incPs.draws) || 0)),
      },
      lifetimeStats: { ...incLt },
    };
  }
  const prevPs = base.playerStats && typeof base.playerStats === 'object' ? base.playerStats : {};
  const prevLt = base.lifetimeStats && typeof base.lifetimeStats === 'object' ? base.lifetimeStats : {};
  const mergedPs = { ...prevPs, ...incPs };
  return {
    ...base,
    ...inc,
    playerStats: {
      wins: Math.max(0, Math.floor(Number(mergedPs.wins) || 0)),
      losses: Math.max(0, Math.floor(Number(mergedPs.losses) || 0)),
      draws: Math.max(0, Math.floor(Number(mergedPs.draws) || 0)),
    },
    lifetimeStats: mergeLifetimeStatsMonotonic(prevLt, incLt, fullReplace),
  };
}

/** Numeric career counters must never decrease on sync unless `fullReplace` (explicit reset). */
function mergeLifetimeStatsMonotonic(prevLt, incLt, fullReplace) {
  if (fullReplace) {
    return incLt && typeof incLt === 'object' ? { ...incLt } : {};
  }
  const prev = prevLt && typeof prevLt === 'object' ? prevLt : {};
  const inc = incLt && typeof incLt === 'object' ? incLt : {};
  const merged = { ...prev };
  const keys = new Set([...Object.keys(prev), ...Object.keys(inc)]);
  for (const key of keys) {
    const p = prev[key];
    const v = inc[key];
    if (v === undefined) continue;
    if (typeof v === 'number' && typeof p === 'number') {
      merged[key] = Math.max(p, v);
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      const pObj = p && typeof p === 'object' && !Array.isArray(p) ? p : {};
      if (key === 'dailyStats') {
        merged[key] = mergeDailyStatsForSync(pObj, v);
      } else if (key === 'winsByTimeControl' || key === 'winsByPersonality') {
        const out = { ...pObj };
        for (const sk of new Set([...Object.keys(pObj), ...Object.keys(v)])) {
          out[sk] = Math.max(Number(pObj[sk]) || 0, Number(v[sk]) || 0);
        }
        merged[key] = out;
      } else {
        merged[key] = mergeLifetimeStatsMonotonic(pObj, v, false);
      }
    } else if (v !== null) {
      merged[key] = v;
    }
  }
  return merged;
}

function mergeSeasonEarnBaselineMonotonic(prevB, incB) {
  const prev = prevB && typeof prevB === 'object' ? prevB : {};
  const inc = incB && typeof incB === 'object' ? incB : {};
  const out = { ...prev };
  for (const key of new Set([...Object.keys(prev), ...Object.keys(inc)])) {
    out[key] = Math.max(Number(prev[key]) || 0, Number(inc[key]) || 0);
  }
  return out;
}

/** Heuristic: how much career activity is stored in lifetime stats (+ record W/L). */
function chessLifetimeCareerScore(lt, playerStats) {
  const stats = lt && typeof lt === 'object' ? lt : {};
  const ps = playerStats && typeof playerStats === 'object' ? playerStats : {};
  let score = 0;
  score += Math.max(0, Number(stats.totalCaptures) || 0);
  score += Math.max(0, Number(stats.checksGiven) || 0);
  score += Math.max(0, Number(stats.promotions) || 0) * 2;
  score += Math.max(0, Number(stats.castlingMoves) || 0) * 2;
  score += Math.max(0, Number(stats.totalGamesPlayed) || 0) * 5;
  score +=
    (Math.max(0, Number(ps.wins) || 0) + Math.max(0, Number(ps.losses) || 0) + Math.max(0, Number(ps.draws) || 0)) *
    10;
  return score;
}

function snapshotChessCareerStatsBackup(chess) {
  if (!chess || typeof chess !== 'object') return null;
  const lt = chess.stats?.lifetimeStats;
  const st = chess.seasonTrack;
  return {
    savedAt: Date.now(),
    stats: {
      playerStats: { ...(chess.stats?.playerStats || {}) },
      lifetimeStats: lt && typeof lt === 'object' ? JSON.parse(JSON.stringify(lt)) : {},
    },
    seasonTrack: st && typeof st === 'object' ? JSON.parse(JSON.stringify(st)) : null,
    seasonBonusPoints: Math.max(0, Math.floor(Number(chess.seasonBonusPoints) || 0)),
  };
}

/** Rebuild minimal W/L/draw totals from synced game history when lifetime stats were wiped. */
function rebuildPlayerStatsFloorFromGameHistory(gameHistory, existingPs) {
  const ps = {
    wins: Math.max(0, Math.floor(Number(existingPs?.wins) || 0)),
    losses: Math.max(0, Math.floor(Number(existingPs?.losses) || 0)),
    draws: Math.max(0, Math.floor(Number(existingPs?.draws) || 0)),
  };
  const hist = Array.isArray(gameHistory) ? gameHistory : [];
  let hw = 0;
  let hl = 0;
  let hd = 0;
  for (const rec of hist) {
    if (!rec || typeof rec !== 'object') continue;
    const color = String(rec.playerColor || '').toLowerCase();
    const result = String(rec.result || '');
    if (result === '1/2-1/2') {
      hd++;
      continue;
    }
    if (result === '1-0') {
      if (color === 'white') hw++;
      else if (color === 'black') hl++;
      continue;
    }
    if (result === '0-1') {
      if (color === 'white') hl++;
      else if (color === 'black') hw++;
    }
  }
  return {
    wins: Math.max(ps.wins, hw),
    losses: Math.max(ps.losses, hl),
    draws: Math.max(ps.draws, hd),
  };
}

/** Wins/losses/draws for display — never below what synced `gameHistory` proves. */
function playerStatsWithGameHistoryFloor(chess) {
  const ps = chess?.stats?.playerStats || {};
  const hist = Array.isArray(chess?.gameHistory) ? chess.gameHistory : [];
  if (!hist.length) {
    return {
      wins: Math.max(0, Math.floor(Number(ps.wins) || 0)),
      losses: Math.max(0, Math.floor(Number(ps.losses) || 0)),
      draws: Math.max(0, Math.floor(Number(ps.draws) || 0)),
    };
  }
  return rebuildPlayerStatsFloorFromGameHistory(hist, ps);
}

function playerGamesCountFromStats(ps) {
  return (
    Math.max(0, Math.floor(Number(ps?.wins) || 0)) +
    Math.max(0, Math.floor(Number(ps?.losses) || 0)) +
    Math.max(0, Math.floor(Number(ps?.draws) || 0))
  );
}

/** Career leaderboard points — achievement pts + season bonus, but not without recorded play. */
function leaderboardCareerPointsFromChess(chess, gamesPlayed) {
  const histLen = Array.isArray(chess?.gameHistory) ? chess.gameHistory.length : 0;
  const games = Math.max(0, Math.floor(Number(gamesPlayed) || 0));
  if (games <= 0 && histLen <= 0) return 0;
  const careerPts = Math.max(0, Math.floor(Number(chess?.points) || 0));
  const seasonBonus = Math.max(0, Math.floor(Number(chess?.seasonBonusPoints) || 0));
  return careerPts + seasonBonus;
}

function pickBestChessCareerBackup(chess) {
  const candidates = [];
  if (chess.careerStatsBackup && typeof chess.careerStatsBackup === 'object') {
    candidates.push(chess.careerStatsBackup);
  }
  if (Array.isArray(chess.careerStatsBackups)) {
    for (const b of chess.careerStatsBackups) {
      if (b && typeof b === 'object') candidates.push(b);
    }
  }
  let best = null;
  let bestScore = -1;
  for (const b of candidates) {
    const s = chessLifetimeCareerScore(b.stats?.lifetimeStats, b.stats?.playerStats);
    if (s > bestScore) {
      bestScore = s;
      best = b;
    }
  }
  return best;
}

function appendChessCareerBackup(chess, snap) {
  if (!snap || !chess || typeof chess !== 'object') return;
  chess.careerStatsBackup = snap;
  const list = Array.isArray(chess.careerStatsBackups) ? chess.careerStatsBackups.slice() : [];
  list.push(snap);
  while (list.length > 8) list.shift();
  chess.careerStatsBackups = list;
}

function applyChessCareerBackupToChess(chess, backup) {
  if (!backup || !chess) return;
  chess.stats = chess.stats && typeof chess.stats === 'object' ? chess.stats : {};
  chess.stats.playerStats = { ...(backup.stats?.playerStats || chess.stats.playerStats || {}) };
  chess.stats.lifetimeStats = mergeLifetimeStatsMonotonic(
    chess.stats.lifetimeStats,
    backup.stats?.lifetimeStats || {},
    false
  );
  if (backup.seasonTrack && typeof backup.seasonTrack === 'object') {
    chess.seasonTrack = JSON.parse(JSON.stringify(backup.seasonTrack));
  }
  if (Object.prototype.hasOwnProperty.call(backup, 'seasonBonusPoints')) {
    chess.seasonBonusPoints = Math.max(
      Math.max(0, Math.floor(Number(chess.seasonBonusPoints) || 0)),
      Math.max(0, Math.floor(Number(backup.seasonBonusPoints) || 0))
    );
  }
}

function repairChessCareerStatsInPlace(chess) {
  if (!chess || typeof chess !== 'object') return { repaired: false, source: null };
  chess.stats = chess.stats && typeof chess.stats === 'object' ? chess.stats : {};
  const prevLt = chess.stats.lifetimeStats;
  const prevScore = chessLifetimeCareerScore(prevLt, chess.stats.playerStats);
  const backup = pickBestChessCareerBackup(chess);
  const backupScore = backup
    ? chessLifetimeCareerScore(backup.stats?.lifetimeStats, backup.stats?.playerStats)
    : 0;

  if (backup && backupScore > prevScore + 15 && backupScore >= 40) {
    applyChessCareerBackupToChess(chess, backup);
    return { repaired: true, source: 'backup' };
  }

  const hist = Array.isArray(chess.gameHistory) ? chess.gameHistory : [];
  if (hist.length > 0) {
    const prevPs = chess.stats.playerStats || {};
    const prevGames = playerGamesCountFromStats(prevPs);
    const floorPs = rebuildPlayerStatsFloorFromGameHistory(hist, prevPs);
    const floorGames = playerGamesCountFromStats(floorPs);
    if (floorGames > prevGames) {
      chess.stats.playerStats = floorPs;
      const prevLt = chess.stats.lifetimeStats;
      const lt = prevLt && typeof prevLt === 'object' ? { ...prevLt } : {};
      lt.totalGamesPlayed = Math.max(Number(lt.totalGamesPlayed) || 0, floorGames, hist.length);
      chess.stats.lifetimeStats = lt;
      return { repaired: true, source: 'gameHistory-floor', needsClientReplay: true };
    }
  }

  const achKeys = chess.achievements && typeof chess.achievements === 'object' ? Object.keys(chess.achievements) : [];
  const achCount = achKeys.filter((k) => {
    const v = chess.achievements[k];
    return v === true || v === 1 || (v && typeof v === 'object');
  }).length;
  const looksWiped = chessLifetimeCareerScore(prevLt, chess.stats.playerStats) < 150 && (hist.length >= 2 || achCount >= 4);

  return { repaired: false, source: null, needsClientReplay: looksWiped && hist.length >= 2 };
}

const CHESS_SEASON_MAX_NODES = 10;
const CHESS_LB_FLAIR_FRAMES = new Set([
  'silver_lane',
  'amber_pulse',
  'violet_arc',
  'gold_filament',
  'amber_corona',
  'solstice_flare',
  'cup_filament',
  'stadium_corona',
  'world_cup_flare',
]);

function padSeason2(n) {
  return String(n).padStart(2, '0');
}

function parseSeasonQuarterWorker(seasonId) {
  const m = /^(\d{4})-(\d{2})$/.exec(String(seasonId || '').trim());
  if (!m) return null;
  const y = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  if (mm === 2 || mm === 5 || mm === 8 || mm === 11) {
    return { canonicalId: `${y}-${padSeason2(mm)}`, anchor: padSeason2(mm), startYear: y };
  }
  if (mm === 1) return { canonicalId: `${y - 1}-11`, anchor: '11', startYear: y - 1 };
  if (mm >= 2 && mm <= 4) return { canonicalId: `${y}-02`, anchor: '02', startYear: y };
  if (mm >= 5 && mm <= 7) return { canonicalId: `${y}-05`, anchor: '05', startYear: y };
  if (mm >= 8 && mm <= 10) return { canonicalId: `${y}-08`, anchor: '08', startYear: y };
  if (mm >= 11 && mm <= 12) return { canonicalId: `${y}-11`, anchor: '11', startYear: y };
  return null;
}

function seasonBoundsUtcWorker(seasonId) {
  const q = parseSeasonQuarterWorker(seasonId);
  if (!q) return null;
  const y = q.startYear;
  const a = q.anchor;
  if (a === '11') {
    return {
      startMs: Date.UTC(y, 10, 1, 0, 0, 0, 0),
      endMs: Date.UTC(y + 1, 1, 1, 0, 0, 0, 0) - 1,
    };
  }
  if (a === '02') {
    return {
      startMs: Date.UTC(y, 1, 1, 0, 0, 0, 0),
      endMs: Date.UTC(y, 4, 1, 0, 0, 0, 0) - 1,
    };
  }
  if (a === '05') {
    return {
      startMs: Date.UTC(y, 4, 1, 0, 0, 0, 0),
      endMs: Date.UTC(y, 7, 1, 0, 0, 0, 0) - 1,
    };
  }
  if (a === '08') {
    return {
      startMs: Date.UTC(y, 7, 1, 0, 0, 0, 0),
      endMs: Date.UTC(y, 10, 1, 0, 0, 0, 0) - 1,
    };
  }
  return null;
}

function utcMonthFromSeasonIdWorker(seasonId) {
  const q = parseSeasonQuarterWorker(seasonId);
  return q ? q.anchor : null;
}

function seasonMechanicalKeyWorker(seasonId) {
  const q = parseSeasonQuarterWorker(seasonId);
  if (!q) return '05';
  const a = q.anchor;
  if (a === '11') return '11';
  if (a === '08') return '07';
  if (a === '05') return '06';
  if (a === '02') return '05';
  return '05';
}

/** Must match `SEASON_TRACK_MECHANICAL_05` in js/chess_seasons.js (claim validation). */
const SEASON_CLAIM_NODES_05 = [
  { challengeAchievementId: 'first_game', bonusPoints: 40, rewards: [{ kind: 'lb_prefix', prefix: '🌲' }] },
  {
    challengeAchievementId: 'knight_to_f3',
    bonusPoints: 57,
    rewards: [{ kind: 'shop', category: 'boards', id: 'season_awakening' }],
  },
  {
    challengeAchievementId: 'bishop_to_f4',
    bonusPoints: 82,
    rewards: [{ kind: 'shop', category: 'highlightColors', id: 'season_glacier_glow' }],
  },
  {
    challengeAchievementId: 'en_passant',
    bonusPoints: 118,
    rewards: [
      { kind: 'shop', category: 'pieces', id: 'season_trail' },
      { kind: 'lb_row_finish', presets: ['emerald_glade', 'glacier_ribbon'] },
    ],
  },
  {
    challengeAchievementId: 'queen_capturer',
    bonusPoints: 169,
    rewards: [{ kind: 'lb_frame', frame: 'silver_lane' }],
  },
  {
    challengeAchievementId: 'capture_master',
    bonusPoints: 242,
    rewards: [{ kind: 'lb_title', title: 'Emerald grove hunter' }],
  },
  {
    challengeAchievementId: 'castler',
    bonusPoints: 347,
    rewards: [
      { kind: 'lb_frame', frame: 'amber_pulse' },
      { kind: 'lb_row_finish', presets: ['violet_canopy', 'moonlit_band'] },
    ],
  },
  {
    challengeAchievementId: 'promoter',
    bonusPoints: 496,
    rewards: [{ kind: 'shop', category: 'boards', id: 'season_rift' }],
  },
  {
    challengeAchievementId: 'checkmate_rook',
    bonusPoints: 709,
    rewards: [{ kind: 'lb_title', title: 'Canopy spire sniper' }],
  },
  {
    challengeAchievementId: 'checkmate_queen',
    bonusPoints: 1015,
    rewards: [
      { kind: 'lb_frame', frame: 'violet_arc' },
      { kind: 'lb_title', title: 'Emerald ascendant' },
      { kind: 'lb_title', title: 'Emerald crown' },
      { kind: 'lb_title', title: 'Canopy finisher' },
      { kind: 'lb_suffix', suffix: '✦' },
      { kind: 'shop', category: 'boards', id: 'season_canopy_crown' },
      { kind: 'shop', category: 'pieces', id: 'season_canopy_pieces' },
      { kind: 'shop', category: 'highlightColors', id: 'season_gilded_leaf' },
      { kind: 'shop', category: 'arrowColors', id: 'season_grove_arrow' },
      { kind: 'shop', category: 'themes', id: 'season_moonlit_canopy' },
      { kind: 'shop', category: 'checkmateEffects', id: 'season_finale_flare' },
      { kind: 'shop', category: 'legalMoveDots', id: 'season_emerald_star' },
      { kind: 'lb_row_finish', presets: ['finale_aurora'] },
    ],
  },
];

/** Must match `SEASON_TRACK_MECHANICAL_06` in js/chess_seasons.js. */
const SEASON_CLAIM_NODES_06 = [
  { challengeAchievementId: 'first_win', bonusPoints: 40, rewards: [{ kind: 'lb_prefix', prefix: '☀️' }] },
  {
    challengeAchievementId: 'solstice_win_dawn_ct',
    bonusPoints: 57,
    rewards: [{ kind: 'shop', category: 'boards', id: 'season_golden_hour' }],
  },
  {
    challengeAchievementId: 'pawn_to_e4',
    bonusPoints: 82,
    rewards: [{ kind: 'shop', category: 'highlightColors', id: 'season_honey_glow' }],
  },
  {
    challengeAchievementId: 'flair_center_1',
    bonusPoints: 118,
    rewards: [
      { kind: 'shop', category: 'pieces', id: 'season_solstice_pieces' },
      { kind: 'lb_row_finish', presets: ['golden_meadow', 'coral_ribbon'] },
    ],
  },
  {
    challengeAchievementId: 'solstice_win_golden_hour_ct',
    bonusPoints: 169,
    rewards: [{ kind: 'lb_frame', frame: 'gold_filament' }],
  },
  {
    challengeAchievementId: 'flair_windmill_1',
    bonusPoints: 242,
    rewards: [{ kind: 'lb_title', title: 'Solstice striker' }],
  },
  {
    challengeAchievementId: 'castle_on_10',
    bonusPoints: 347,
    rewards: [
      { kind: 'lb_frame', frame: 'amber_corona' },
      { kind: 'lb_row_finish', presets: ['dusk_ember', 'champagne_band'] },
    ],
  },
  {
    challengeAchievementId: 'underpromote',
    bonusPoints: 496,
    rewards: [{ kind: 'shop', category: 'boards', id: 'season_high_sun' }],
  },
  {
    challengeAchievementId: 'checkmate_bishop',
    bonusPoints: 709,
    rewards: [{ kind: 'lb_title', title: 'High-noon hunter' }],
  },
  {
    challengeAchievementId: 'solstice_win_night_ct',
    bonusPoints: 1015,
    rewards: [
      { kind: 'lb_frame', frame: 'solstice_flare' },
      { kind: 'lb_title', title: 'Solstice ascendant' },
      { kind: 'lb_title', title: 'Golden crown' },
      { kind: 'lb_title', title: 'Long-day finisher' },
      { kind: 'lb_suffix', suffix: '✧' },
      { kind: 'shop', category: 'boards', id: 'season_solstice_crown' },
      { kind: 'shop', category: 'pieces', id: 'season_crown_regalia' },
      { kind: 'shop', category: 'highlightColors', id: 'season_gilded_ray' },
      { kind: 'shop', category: 'arrowColors', id: 'season_solar_arrow' },
      { kind: 'shop', category: 'themes', id: 'season_solstice_gold' },
      { kind: 'shop', category: 'checkmateEffects', id: 'season_solar_bloom' },
      { kind: 'shop', category: 'legalMoveDots', id: 'season_solar_star' },
      { kind: 'lb_row_finish', presets: ['solstice_finale'] },
    ],
  },
];

/** Must match `SEASON_TRACK_MECHANICAL_07` in js/chess_seasons.js. */
const SEASON_CLAIM_NODES_07 = [
  { challengeAchievementId: 'first_win', bonusPoints: 40, rewards: [{ kind: 'lb_prefix', prefix: '⚽' }] },
  {
    challengeAchievementId: 'flair_orchestra_1',
    bonusPoints: 57,
    rewards: [{ kind: 'shop', category: 'boards', id: 'season_kickoff_pitch' }],
  },
  {
    challengeAchievementId: 'flair_pawn_storm_1',
    bonusPoints: 82,
    rewards: [{ kind: 'shop', category: 'highlightColors', id: 'season_pitch_glow' }],
  },
  {
    challengeAchievementId: 'flair_rook_highway_1',
    bonusPoints: 118,
    rewards: [
      { kind: 'shop', category: 'pieces', id: 'season_world_cup_kit' },
      { kind: 'lb_row_finish', presets: ['pitch_grass', 'stadium_lights'] },
    ],
  },
  {
    challengeAchievementId: 'flair_windmill_1',
    bonusPoints: 169,
    rewards: [{ kind: 'lb_frame', frame: 'cup_filament' }],
  },
  {
    challengeAchievementId: 'en_passant',
    bonusPoints: 242,
    rewards: [{ kind: 'lb_title', title: 'Cup striker' }],
  },
  {
    challengeAchievementId: 'flair_triple_promo_1',
    bonusPoints: 347,
    rewards: [
      { kind: 'lb_frame', frame: 'stadium_corona' },
      { kind: 'lb_row_finish', presets: ['victory_march', 'cup_anthem'] },
    ],
  },
  {
    challengeAchievementId: 'flair_queen_tour_1',
    bonusPoints: 496,
    rewards: [{ kind: 'shop', category: 'boards', id: 'season_championship_pitch' }],
  },
  {
    challengeAchievementId: 'underpromote',
    bonusPoints: 709,
    rewards: [{ kind: 'lb_title', title: 'Golden boot' }],
  },
  {
    challengeAchievementId: 'flair_phoenix_1',
    bonusPoints: 1015,
    rewards: [
      { kind: 'lb_frame', frame: 'world_cup_flare' },
      { kind: 'lb_title', title: 'World Cup ascendant' },
      { kind: 'lb_title', title: 'Trophy bearer' },
      { kind: 'lb_title', title: 'Final whistle finisher' },
      { kind: 'lb_suffix', suffix: '🏆' },
      { kind: 'shop', category: 'boards', id: 'season_world_cup_final' },
      { kind: 'shop', category: 'pieces', id: 'season_trophy_regalia' },
      { kind: 'shop', category: 'highlightColors', id: 'season_golden_goal' },
      { kind: 'shop', category: 'arrowColors', id: 'season_cup_arrow' },
      { kind: 'shop', category: 'themes', id: 'season_world_cup' },
      { kind: 'shop', category: 'checkmateEffects', id: 'season_cup_celebration' },
      { kind: 'shop', category: 'legalMoveDots', id: 'season_pitch_star' },
      { kind: 'lb_row_finish', presets: ['world_cup_finale'] },
    ],
  },
];

/** Winter holiday quarter (Nov–Jan); must match `SEASON_TRACK_MECHANICAL_11` in js/chess_seasons.js. */
const SEASON_CLAIM_NODES_11 = [
  { challengeAchievementId: 'first_win', bonusPoints: 40, rewards: [{ kind: 'lb_prefix', prefix: '🎄' }] },
  {
    challengeAchievementId: 'solstice_win_night_ct',
    bonusPoints: 57,
    rewards: [{ kind: 'shop', category: 'boards', id: 'season_winter_frostline' }],
  },
  {
    challengeAchievementId: 'pawn_to_e4',
    bonusPoints: 82,
    rewards: [{ kind: 'shop', category: 'highlightColors', id: 'season_winter_lantern_glow' }],
  },
  {
    challengeAchievementId: 'castle_on_10',
    bonusPoints: 118,
    rewards: [
      { kind: 'shop', category: 'pieces', id: 'season_winter_snowsilhouette' },
      { kind: 'lb_row_finish', presets: ['emerald_glade', 'glacier_ribbon'] },
    ],
  },
  {
    challengeAchievementId: 'underpromote',
    bonusPoints: 169,
    rewards: [{ kind: 'lb_frame', frame: 'silver_lane' }],
  },
  {
    challengeAchievementId: 'solstice_win_dawn_ct',
    bonusPoints: 242,
    rewards: [{ kind: 'lb_title', title: 'Ornament skewer' }],
  },
  {
    challengeAchievementId: 'checkmate_bishop',
    bonusPoints: 347,
    rewards: [
      { kind: 'lb_frame', frame: 'amber_pulse' },
      { kind: 'lb_row_finish', presets: ['violet_canopy', 'moonlit_band'] },
    ],
  },
  {
    challengeAchievementId: 'castler',
    bonusPoints: 496,
    rewards: [{ kind: 'shop', category: 'boards', id: 'season_winter_aurora_path' }],
  },
  {
    challengeAchievementId: 'checkmate_knight',
    bonusPoints: 709,
    rewards: [{ kind: 'lb_title', title: 'Generous gambit' }],
  },
  {
    challengeAchievementId: 'checkmate_queen',
    bonusPoints: 1015,
    rewards: [
      { kind: 'lb_frame', frame: 'violet_arc' },
      { kind: 'lb_title', title: 'Holiday ascendant' },
      { kind: 'lb_title', title: 'Frost crown' },
      { kind: 'lb_title', title: 'Hearthside finisher' },
      { kind: 'lb_suffix', suffix: '❄' },
      { kind: 'shop', category: 'boards', id: 'season_winter_hearth_crown' },
      { kind: 'shop', category: 'pieces', id: 'season_winter_regalia' },
      { kind: 'shop', category: 'highlightColors', id: 'season_winter_holly_gleam' },
      { kind: 'shop', category: 'arrowColors', id: 'season_winter_starfall_arrow' },
      { kind: 'shop', category: 'themes', id: 'season_winter_holiday' },
      { kind: 'shop', category: 'checkmateEffects', id: 'season_winter_hearth_flare' },
      { kind: 'shop', category: 'legalMoveDots', id: 'season_winter_snowflake_star' },
      { kind: 'lb_row_finish', presets: ['finale_aurora'] },
    ],
  },
];

/** @deprecated alias */
const SEASON_CLAIM_NODES = SEASON_CLAIM_NODES_05;

const SEASON_MONTHS_HIDDEN_UNTIL_START_WORKER = new Set(['11']);

function getSeasonClaimNodesForSeasonId(seasonId) {
  const key = seasonMechanicalKeyWorker(seasonId);
  if (key === '11') return SEASON_CLAIM_NODES_11;
  if (key === '07') return SEASON_CLAIM_NODES_07;
  if (key === '06') return SEASON_CLAIM_NODES_06;
  return SEASON_CLAIM_NODES_05;
}

function isSeasonPubliclyVisibleWorker(seasonId) {
  const anchor = utcMonthFromSeasonIdWorker(seasonId);
  if (!anchor || !SEASON_MONTHS_HIDDEN_UNTIL_START_WORKER.has(anchor)) return true;
  const bounds = seasonBoundsUtcWorker(seasonId);
  if (!bounds) return false;
  return Date.now() >= bounds.startMs;
}

/** Upcoming hidden season id while preview window is open (October UTC before winter). */
function adminPreviewSeasonIdIfOpen() {
  const d = new Date();
  const utcMon = d.getUTCMonth() + 1;
  const y = d.getUTCFullYear();
  if (utcMon === 10) {
    const sid = `${y}-11`;
    if (!isSeasonPubliclyVisibleWorker(sid)) return sid;
  }
  return null;
}

/** @deprecated alias */
function adminPreviewJuneSeasonIdIfOpen() {
  return adminPreviewSeasonIdIfOpen();
}

function isValidAdminPreviewSeasonId(seasonId) {
  const sid = String(seasonId || '').trim();
  const open = adminPreviewSeasonIdIfOpen();
  return open != null && sid === open;
}

function compareSeasonIdsWorker(a, b) {
  const ba = seasonBoundsUtcWorker(a);
  const bb = seasonBoundsUtcWorker(b);
  if (ba && bb) return ba.startMs - bb.startMs;
  return String(a || '').trim().localeCompare(String(b || '').trim());
}

/** Roll stale season saves to the live UTC month; drop May preview stash once June is live. */
function ensureSeasonTrackAlignedToUtcMonth(chess) {
  if (!chess || typeof chess !== 'object') return false;
  const utcSid = utcChessSeasonIdNow();
  const previewOpen = adminPreviewSeasonIdIfOpen();
  let st = chess.seasonTrack && typeof chess.seasonTrack === 'object' ? chess.seasonTrack : {};
  const stSid = String(st.seasonId || '').trim();
  let changed = false;

  if (!previewOpen && chess.seasonTrackSavedBeforePreview) {
    delete chess.seasonTrackSavedBeforePreview;
    changed = true;
  }

  if (previewOpen && stSid === previewOpen) {
    return changed;
  }
  if (stSid === utcSid) {
    return changed;
  }

  if (!/^\d{4}-\d{2}$/.test(stSid) || compareSeasonIdsWorker(stSid, utcSid) < 0) {
    if (persistSeasonLbRowPresetsFromProgress(chess, stSid, st.nodesCompleted)) changed = true;
    const prevOwned = st.lbFlairUnlocked && typeof st.lbFlairUnlocked === 'object' ? st.lbFlairUnlocked : {};
    chess.seasonTrack = {
      seasonId: utcSid,
      nodesCompleted: 0,
      lbFlair: sanitizeChessLbFlair(st.lbFlair),
      lbFlairUnlocked: {
        frames: uniqStrings(prevOwned.frames || []),
        titles: uniqStrings(prevOwned.titles || []),
        prefixes: uniqStrings(prevOwned.prefixes || []),
        suffixes: uniqStrings(prevOwned.suffixes || []),
      },
      earnBaseline: snapshotSeasonEarnBaselineFromChess(chess),
    };
    return true;
  }

  return changed;
}

function cloneSeasonTrackState(st) {
  if (!st || typeof st !== 'object') return null;
  const prevOwned = st.lbFlairUnlocked && typeof st.lbFlairUnlocked === 'object' ? st.lbFlairUnlocked : {};
  return {
    seasonId: String(st.seasonId || '').trim(),
    nodesCompleted: Math.min(
      CHESS_SEASON_MAX_NODES,
      Math.max(0, Math.floor(Number(st.nodesCompleted) || 0))
    ),
    earnBaseline:
      st.earnBaseline && typeof st.earnBaseline === 'object' ? { ...st.earnBaseline } : {},
    lbFlair: sanitizeChessLbFlair(st.lbFlair),
    lbFlairUnlocked: {
      frames: uniqStrings(prevOwned.frames || []),
      titles: uniqStrings(prevOwned.titles || []),
      prefixes: uniqStrings(prevOwned.prefixes || []),
      suffixes: uniqStrings(prevOwned.suffixes || []),
    },
  };
}

/** Point `chess.seasonTrack` at the preview month (stash live-month progress first). */
function ensureAdminPreviewSeasonTrack(chess, previewSeasonId) {
  let st = chess.seasonTrack && typeof chess.seasonTrack === 'object' ? chess.seasonTrack : {};
  const curSid = String(st.seasonId || '').trim();
  if (curSid === previewSeasonId) {
    chess.seasonTrack = { ...st };
    return;
  }
  if (/^\d{4}-\d{2}$/.test(curSid) && curSid !== previewSeasonId) {
    const cloned = cloneSeasonTrackState(st);
    if (cloned) chess.seasonTrackSavedBeforePreview = cloned;
  }
  const prevOwned = st.lbFlairUnlocked && typeof st.lbFlairUnlocked === 'object' ? st.lbFlairUnlocked : {};
  chess.seasonTrack = {
    seasonId: previewSeasonId,
    nodesCompleted: 0,
    earnBaseline: snapshotSeasonEarnBaselineFromChess(chess),
    lbFlair: sanitizeChessLbFlair(st.lbFlair),
    lbFlairUnlocked: {
      frames: uniqStrings(prevOwned.frames || []),
      titles: uniqStrings(prevOwned.titles || []),
      prefixes: uniqStrings(prevOwned.prefixes || []),
      suffixes: uniqStrings(prevOwned.suffixes || []),
    },
  };
}

/** Must match `SEASON_STEP_BUYOUT_POINTS` in js/chess_seasons.js */
const SEASON_STEP_BUYOUT_POINTS = Object.freeze([
  500, 1000, 3000, 5000, 8000, 12000, 15000, 18000, 20000, 30000,
]);

/** Same pool as TrifangX shop: achievement points + cheat minus pointsSpent (not career/leaderboard total). */
function getChessShopSpendable(chess) {
  const fromAch = Math.max(0, Math.floor(Number(chess?.points) || 0));
  const cheat = Math.max(0, Math.floor(Number(chess?.cheatPoints) || 0));
  const spent = Math.max(0, Math.floor(Number(chess?.pointsSpent) || 0));
  return Math.max(0, fromAch + cheat - spent);
}

function seasonTrackNodesCompletedFromChess(chess) {
  const st = chess?.seasonTrack && typeof chess.seasonTrack === 'object' ? chess.seasonTrack : {};
  return Math.min(CHESS_SEASON_MAX_NODES, Math.max(0, Math.floor(Number(st.nodesCompleted) || 0)));
}

function seasonTrackIdFromChess(chess) {
  const st = chess?.seasonTrack && typeof chess.seasonTrack === 'object' ? chess.seasonTrack : {};
  const sid = String(st.seasonId || '').trim();
  return /^\d{4}-\d{2}$/.test(sid) ? sid : '';
}

/** One congratulations email per UTC season id, when `nodesCompleted` crosses to 10 (same rules as milestone mail). */
async function maybeSendSeasonTrackFinaleEmail(env, storage, userData, prevChess, nextChess) {
  const prevN = seasonTrackNodesCompletedFromChess(prevChess || {});
  const nextN = seasonTrackNodesCompletedFromChess(nextChess || {});
  if (!(prevN < CHESS_SEASON_MAX_NODES && nextN >= CHESS_SEASON_MAX_NODES)) return;

  const seasonId = seasonTrackIdFromChess(nextChess) || seasonTrackIdFromChess(prevChess);
  if (!seasonId) return;

  const email = normalizeEmail(userData.email || '');
  if (!email || !isLikelyRealEmail(email)) return;
  if (userData.emailVerified === false) return;

  if (!userData.milestonesEmailNotified || typeof userData.milestonesEmailNotified !== 'object') {
    userData.milestonesEmailNotified = {};
  }
  const key = `trifangx_season_finale_${seasonId}`;
  if (userData.milestonesEmailNotified[key]) return;

  const username = userData.username || 'Player';
  const bonus = Math.max(0, Math.floor(Number(nextChess?.seasonBonusPoints) || 0));
  const base = siteMarketingBase(env);
  const parts = buildSeasonTrackFinaleEmail({
    username,
    seasonId,
    seasonBonusPoints: bonus,
    chessUrl: `${base}/chess_engine.html`,
    trackUrl: `${base}/chess-season-track.html`,
  });

  try {
    await dispatchTransactionalEmail(env, { to: email, subject: parts.subject, html: parts.html, text: parts.text });
    userData.milestonesEmailNotified[key] = Date.now();
    await storage.put('userData', userData);
  } catch (err) {
    const w = summarizeEmailSendError(err);
    console.error('Season track finale email failed', seasonId, w.code, w.message);
  }
}

function utcChessSeasonIdNow() {
  const d = new Date();
  const y = d.getUTCFullYear();
  const mo = d.getUTCMonth() + 1;
  if (mo >= 11) return `${y}-11`;
  if (mo === 1) return `${y - 1}-11`;
  if (mo <= 4) return `${y}-02`;
  if (mo <= 7) return `${y}-05`;
  return `${y}-08`;
}

/** Snapshot career counters after a season claim so the next step only earns post-claim progress. */
function snapshotSeasonEarnBaselineFromChess(chess) {
  const ps = chess?.stats?.playerStats || {};
  const ltRaw = chess?.stats?.lifetimeStats;
  const lt = ltRaw && typeof ltRaw === 'object' ? ltRaw : {};
  const w = Math.max(0, Number(ps.wins) || 0);
  const l = Math.max(0, Number(ps.losses) || 0);
  const dr = Math.max(0, Number(ps.draws) || 0);
  return {
    games: w + l + dr,
    wins: w,
    castlingMoves: Math.max(0, Number(lt.castlingMoves) || 0),
    promotions: Math.max(0, Number(lt.promotions) || 0),
    capturedRooks: Math.max(0, Number(lt.capturedRooks) || 0),
    checkmateWithQueen: Math.max(0, Number(lt.checkmateWithQueen) || 0),
    knightToF3: Math.max(0, Number(lt.knightToF3) || 0),
    bishopToF4: Math.max(0, Number(lt.bishopToF4) || 0),
    enPassants: Math.max(0, Number(lt.enPassants) || 0),
    capturesByQueen: Math.max(0, Number(lt.capturesByQueen) || 0),
    totalCaptures: Math.max(0, Number(lt.totalCaptures) || 0),
    checkmateWithRook: Math.max(0, Number(lt.checkmateWithRook) || 0),
    pawnToE4: Math.max(0, Number(lt.pawnToE4) || 0),
    castledOnMove10: Math.max(0, Number(lt.castledOnMove10) || 0),
    underpromotions: Math.max(0, Number(lt.underpromotions) || 0),
    checkmateWithBishop: Math.max(0, Number(lt.checkmateWithBishop) || 0),
    creativeCenterDominationWins: Math.max(0, Number(lt.creativeCenterDominationWins) || 0),
    creativeWindmillWins: Math.max(0, Number(lt.creativeWindmillWins) || 0),
    winsFinishedBefore10amCt: Math.max(0, Number(lt.winsFinishedBefore10amCt) || 0),
    winsFinishedGoldenHourCt: Math.max(0, Number(lt.winsFinishedGoldenHourCt) || 0),
    winsFinishedAfter9pmCt: Math.max(0, Number(lt.winsFinishedAfter9pmCt) || 0),
    creativeFullOrchestraWins: Math.max(0, Number(lt.creativeFullOrchestraWins) || 0),
    creativeRookLadderWins: Math.max(0, Number(lt.creativeRookLadderWins) || 0),
    creativeForkFeastWins: Math.max(0, Number(lt.creativeForkFeastWins) || 0),
    checkmateWithKnight: Math.max(0, Number(lt.checkmateWithKnight) || 0),
    creativeQueenDownWins: Math.max(0, Number(lt.creativeQueenDownWins) || 0),
    creativePawnStormWins: Math.max(0, Number(lt.creativePawnStormWins) || 0),
    creativeSacrificeSymphonyWins: Math.max(0, Number(lt.creativeSacrificeSymphonyWins) || 0),
    creativeRookBatteryWins: Math.max(0, Number(lt.creativeRookBatteryWins) || 0),
    creativeQueenGrandTourWins: Math.max(0, Number(lt.creativeQueenGrandTourWins) || 0),
    creativeTriplePromotionWins: Math.max(0, Number(lt.creativeTriplePromotionWins) || 0),
    creativePinGalleryWins: Math.max(0, Number(lt.creativePinGalleryWins) || 0),
    creativeSkewerSalonWins: Math.max(0, Number(lt.creativeSkewerSalonWins) || 0),
    creativeKingMarathonWins: Math.max(0, Number(lt.creativeKingMarathonWins) || 0),
    creativeZwischenzugWins: Math.max(0, Number(lt.creativeZwischenzugWins) || 0),
    comebackWins: Math.max(0, Number(lt.comebackWins) || 0),
  };
}

/** Same targets as `js/chess_seasons.js` SEASON_STEP_EARN_RULES — season claims use deltas vs `earnBaseline`, not legacy achievement flags. */
const SEASON_STEP_EARN_RULES = Object.freeze({
  first_game: { type: 'games', target: 1 },
  knight_to_f3: { type: 'lifetime', key: 'knightToF3', target: 1 },
  bishop_to_f4: { type: 'lifetime', key: 'bishopToF4', target: 1 },
  en_passant: { type: 'lifetime', key: 'enPassants', target: 1 },
  queen_capturer: { type: 'lifetime', key: 'capturesByQueen', target: 10 },
  capture_master: { type: 'lifetime', key: 'totalCaptures', target: 50 },
  castler: { type: 'lifetime', key: 'castlingMoves', target: 5 },
  promoter: { type: 'lifetime', key: 'promotions', target: 5 },
  checkmate_rook: { type: 'lifetime', key: 'checkmateWithRook', target: 1 },
  checkmate_queen: { type: 'lifetime', key: 'checkmateWithQueen', target: 1 },
  first_win: { type: 'wins', target: 1 },
  solstice_win_dawn_ct: { type: 'lifetime', key: 'winsFinishedBefore10amCt', target: 1 },
  pawn_to_e4: { type: 'lifetime', key: 'pawnToE4', target: 1 },
  flair_center_1: { type: 'lifetime', key: 'creativeCenterDominationWins', target: 1 },
  solstice_win_golden_hour_ct: { type: 'lifetime', key: 'winsFinishedGoldenHourCt', target: 1 },
  flair_windmill_1: { type: 'lifetime', key: 'creativeWindmillWins', target: 1 },
  castle_on_10: { type: 'lifetime', key: 'castledOnMove10', target: 1 },
  underpromote: { type: 'lifetime', key: 'underpromotions', target: 1 },
  checkmate_bishop: { type: 'lifetime', key: 'checkmateWithBishop', target: 1 },
  solstice_win_night_ct: { type: 'lifetime', key: 'winsFinishedAfter9pmCt', target: 1 },
  flair_orchestra_1: { type: 'lifetime', key: 'creativeFullOrchestraWins', target: 1 },
  flair_rook_highway_1: { type: 'lifetime', key: 'creativeRookLadderWins', target: 1 },
  flair_forks_1: { type: 'lifetime', key: 'creativeForkFeastWins', target: 1 },
  checkmate_knight: { type: 'lifetime', key: 'checkmateWithKnight', target: 1 },
  flair_phoenix_1: { type: 'lifetime', key: 'creativeQueenDownWins', target: 1 },
  flair_pawn_storm_1: { type: 'lifetime', key: 'creativePawnStormWins', target: 1 },
  flair_sacrifice_1: { type: 'lifetime', key: 'creativeSacrificeSymphonyWins', target: 1 },
  flair_battery_1: { type: 'lifetime', key: 'creativeRookBatteryWins', target: 1 },
  flair_queen_tour_1: { type: 'lifetime', key: 'creativeQueenGrandTourWins', target: 1 },
  flair_triple_promo_1: { type: 'lifetime', key: 'creativeTriplePromotionWins', target: 1 },
  flair_pins_1: { type: 'lifetime', key: 'creativePinGalleryWins', target: 1 },
  flair_skewer_1: { type: 'lifetime', key: 'creativeSkewerSalonWins', target: 1 },
  flair_king_hike_1: { type: 'lifetime', key: 'creativeKingMarathonWins', target: 1 },
  flair_zwischen_1: { type: 'lifetime', key: 'creativeZwischenzugWins', target: 1 },
  flair_comeback_1: { type: 'lifetime', key: 'comebackWins', target: 1 },
});

function readEarnBaselineField(baseline, key) {
  if (!baseline || typeof baseline !== 'object') return 0;
  return Math.max(0, Number(baseline[key]) || 0);
}

/** Merge stored baseline with snapshot defaults (missing keys → 0) so empty `{}` never inflates progress. */
function coalesceEarnBaselineWorker(stored) {
  const template = snapshotSeasonEarnBaselineFromChess({
    stats: { playerStats: { wins: 0, losses: 0, draws: 0 }, lifetimeStats: {} },
  });
  Object.keys(template).forEach((k) => {
    template[k] = 0;
  });
  if (!stored || typeof stored !== 'object') return template;
  const out = { ...template };
  for (const k of Object.keys(stored)) {
    out[k] = Math.max(0, Number(stored[k]) || 0);
  }
  return out;
}

/** Backfill empty or legacy saves so claim validation matches season-track UI. */
function ensureSeasonTrackEarnBaselineFilled(chess) {
  if (!chess || typeof chess !== 'object') return false;
  const st = chess.seasonTrack && typeof chess.seasonTrack === 'object' ? chess.seasonTrack : null;
  if (!st) return false;
  const sid = String(st.seasonId || '').trim();
  if (!/^\d{4}-\d{2}$/.test(sid)) return false;
  const b = st.earnBaseline;
  const empty = !b || typeof b !== 'object' || Object.keys(b).length === 0;
  const snap = snapshotSeasonEarnBaselineFromChess(chess);
  if (empty) {
    st.earnBaseline = snap;
    chess.seasonTrack = st;
    return true;
  }
  let changed = false;
  const out = { ...b };
  for (const key of Object.keys(snap)) {
    if (!Object.prototype.hasOwnProperty.call(out, key)) {
      out[key] = 0;
      changed = true;
    }
  }
  if (changed) {
    st.earnBaseline = out;
    chess.seasonTrack = st;
  }
  return empty || changed;
}

function seasonChallengeMetSinceBaseline(chess, baseline, achId) {
  const id = String(achId || '');
  const rule = SEASON_STEP_EARN_RULES[id];
  if (!rule) return false;
  baseline = coalesceEarnBaselineWorker(baseline);
  const ps = chess?.stats?.playerStats || {};
  const w = Math.max(0, Number(ps.wins) || 0);
  const l = Math.max(0, Number(ps.losses) || 0);
  const dr = Math.max(0, Number(ps.draws) || 0);
  const games = w + l + dr;
  const ltRaw = chess?.stats?.lifetimeStats;
  const lt = ltRaw && typeof ltRaw === 'object' ? ltRaw : {};
  const g = (k) => Math.max(0, Number(lt[k]) || 0);
  if (rule.type === 'games') {
    return games - readEarnBaselineField(baseline, 'games') >= rule.target;
  }
  if (rule.type === 'wins') {
    return w - readEarnBaselineField(baseline, 'wins') >= rule.target;
  }
  if (rule.type === 'lifetime') {
    return g(rule.key) - readEarnBaselineField(baseline, rule.key) >= rule.target;
  }
  return false;
}

function chessAchievementUnlocked(rawAchievements, achId) {
  const key = String(achId || '');
  if (!key || !rawAchievements || typeof rawAchievements !== 'object' || Array.isArray(rawAchievements)) {
    return false;
  }
  const v = rawAchievements[key];
  if (v === true || v === 1) return true;
  if (v && typeof v === 'object' && !Array.isArray(v)) return true;
  return false;
}

function uniqStrings(a) {
  return [...new Set((Array.isArray(a) ? a : []).map((x) => String(x)))];
}

/** Per-category union so a stale client sync cannot drop server-side season shop unlocks. */
const SHOP_UNLOCK_MERGE_KEYS = [
  'boards',
  'pieces',
  'highlightColors',
  'arrowColors',
  'legalMoveDots',
  'themes',
  'timeControls',
  'checkmateEffects',
  'leaderboardRowColors',
];

function mergeShopUnlocksForSync(prevShop, incShop) {
  const p = prevShop && typeof prevShop === 'object' ? prevShop : {};
  const i = incShop && typeof incShop === 'object' ? incShop : {};
  const out = { ...p };
  for (const cat of SHOP_UNLOCK_MERGE_KEYS) {
    out[cat] = uniqStrings([...(Array.isArray(p[cat]) ? p[cat] : []), ...(Array.isArray(i[cat]) ? i[cat] : [])]);
  }
  return out;
}

function applySeasonClaimRewardsToChess(chess, node) {
  const shop =
    chess.shopUnlocks && typeof chess.shopUnlocks === 'object' ? { ...chess.shopUnlocks } : {};
  const categories = [
    'boards',
    'pieces',
    'highlightColors',
    'arrowColors',
    'legalMoveDots',
    'themes',
    'timeControls',
    'leaderboardRowColors',
  ];
  for (const cat of categories) {
    if (!Array.isArray(shop[cat])) shop[cat] = shop[cat] ? [...shop[cat]] : [];
  }
  if (!Array.isArray(shop.checkmateEffects)) shop.checkmateEffects = shop.checkmateEffects ? [...shop.checkmateEffects] : [];

  const st =
    chess.seasonTrack && typeof chess.seasonTrack === 'object' ? { ...chess.seasonTrack } : {};
  const prevOwned = st.lbFlairUnlocked && typeof st.lbFlairUnlocked === 'object' ? st.lbFlairUnlocked : {};
  const owned = {
    frames: [...(prevOwned.frames || [])],
    titles: [...(prevOwned.titles || [])],
    prefixes: [...(prevOwned.prefixes || [])],
    suffixes: [...(prevOwned.suffixes || [])],
  };
  let lbFlair = { ...(st.lbFlair && typeof st.lbFlair === 'object' ? st.lbFlair : {}) };

  const rewards = Array.isArray(node.rewards) ? node.rewards : [];
  let lbTitleEquippedThisNode = false;
  for (const r of rewards) {
    if (!r || typeof r !== 'object') continue;
    if (r.kind === 'shop' && r.category && r.id) {
      const cat = String(r.category);
      if (!shop[cat]) shop[cat] = [];
      const id = String(r.id);
      if (!shop[cat].includes(id)) shop[cat].push(id);
    } else if (r.kind === 'lb_frame' && r.frame && CHESS_LB_FLAIR_FRAMES.has(String(r.frame))) {
      const f = String(r.frame);
      if (!owned.frames.includes(f)) owned.frames.push(f);
      lbFlair = { ...lbFlair, frame: f };
    } else if (r.kind === 'lb_title' && r.title) {
      const t = String(r.title).trim().slice(0, 24);
      if (t) {
        if (!owned.titles.includes(t)) owned.titles.push(t);
        if (!lbTitleEquippedThisNode) {
          lbFlair = { ...lbFlair, title: t };
          lbTitleEquippedThisNode = true;
        }
      }
    } else if (r.kind === 'lb_prefix' && r.prefix != null) {
      const p = [...String(r.prefix)].slice(0, 3).join('');
      if (p && !owned.prefixes.includes(p)) owned.prefixes.push(p);
      lbFlair = { ...lbFlair, prefix: p };
    } else if (r.kind === 'lb_suffix' && r.suffix != null) {
      const s = [...String(r.suffix)].slice(0, 3).join('');
      if (s && !owned.suffixes.includes(s)) owned.suffixes.push(s);
      lbFlair = { ...lbFlair, suffix: s };
    } else if (r.kind === 'lb_row_finish' && Array.isArray(r.presets)) {
      for (const pid of r.presets) {
        const id = String(pid || '').trim();
        if (!/^[a-z0-9_]+$/.test(id)) continue;
        if (!Object.prototype.hasOwnProperty.call(LB_ROW_PRESET_MIN_NODES, id)) continue;
        const tok = `lbrow:${id}`;
        if (!shop.leaderboardRowColors.includes(tok)) shop.leaderboardRowColors.push(tok);
      }
    }
  }

  st.lbFlairUnlocked = {
    frames: uniqStrings(owned.frames),
    titles: uniqStrings(owned.titles),
    prefixes: uniqStrings(owned.prefixes),
    suffixes: uniqStrings(owned.suffixes),
  };
  st.lbFlair = sanitizeChessLbFlair(lbFlair);
  chess.shopUnlocks = ensureChessShopUnlockBasics(shop);
  chess.seasonTrack = st;
}

function sanitizeChessLbFlair(raw) {
  const out = { frame: null, title: null, prefix: '', suffix: '' };
  if (!raw || typeof raw !== 'object') return out;
  const frame = raw.frame != null ? String(raw.frame) : '';
  if (frame && CHESS_LB_FLAIR_FRAMES.has(frame)) out.frame = frame;
  const title = raw.title != null ? String(raw.title).trim() : '';
  if (title.length > 0 && title.length <= 24) {
    out.title = title.replace(/[\u0000-\u001f\u007f]/g, '');
  }
  const prefix = raw.prefix != null ? String(raw.prefix) : '';
  out.prefix = [...prefix].slice(0, 3).join('');
  const suffix = raw.suffix != null ? String(raw.suffix) : '';
  out.suffix = [...suffix].slice(0, 3).join('');
  return out;
}

function mergeChessSeasonFieldsForSync(prevChess, incomingSeasonTrack, incomingBonus) {
  const prevBp = Math.max(0, Math.floor(Number(prevChess?.seasonBonusPoints) || 0));
  const incBp = Math.max(0, Math.floor(Number(incomingBonus) || 0));
  const seasonBonusPoints = Math.max(prevBp, incBp);

  const prevT =
    prevChess && prevChess.seasonTrack && typeof prevChess.seasonTrack === 'object'
      ? prevChess.seasonTrack
      : {};
  const incT = incomingSeasonTrack && typeof incomingSeasonTrack === 'object' ? incomingSeasonTrack : null;
  if (!incT) {
    return {
      seasonBonusPoints,
      seasonTrack: { ...prevT },
    };
  }

  const pSid = String(prevT.seasonId || '');
  const iSid = String(incT.seasonId || '').trim();

  let nodesCompleted = Math.max(0, Math.floor(Number(prevT.nodesCompleted) || 0));
  const incN = Math.max(0, Math.floor(Number(incT.nodesCompleted) || 0));
  if (iSid && pSid && iSid === pSid) {
    nodesCompleted = Math.max(nodesCompleted, incN);
  } else if (iSid) {
    nodesCompleted = Math.min(CHESS_SEASON_MAX_NODES, incN);
  }
  nodesCompleted = Math.min(CHESS_SEASON_MAX_NODES, nodesCompleted);

  const mergedFlair = sanitizeChessLbFlair({ ...(prevT.lbFlair && typeof prevT.lbFlair === 'object' ? prevT.lbFlair : {}), ...(incT.lbFlair && typeof incT.lbFlair === 'object' ? incT.lbFlair : {}) });

  const prevOwnedF =
    prevT.lbFlairUnlocked && typeof prevT.lbFlairUnlocked === 'object' ? prevT.lbFlairUnlocked : {};
  const incOwnedF =
    incT.lbFlairUnlocked && typeof incT.lbFlairUnlocked === 'object' ? incT.lbFlairUnlocked : {};
  const uniq = (a) => [...new Set((Array.isArray(a) ? a : []).map((x) => String(x)))];
  const mergedOwned = {
    frames: uniq([...(prevOwnedF.frames || []), ...(incOwnedF.frames || [])]),
    titles: uniq([...(prevOwnedF.titles || []), ...(incOwnedF.titles || [])]),
    prefixes: uniq([...(prevOwnedF.prefixes || []), ...(incOwnedF.prefixes || [])]),
    suffixes: uniq([...(prevOwnedF.suffixes || []), ...(incOwnedF.suffixes || [])]),
  };

  const seasonTrack = {
    ...prevT,
    ...incT,
    seasonId: iSid || pSid || prevT.seasonId,
    nodesCompleted,
    earnBaseline: mergeSeasonEarnBaselineMonotonic(prevT.earnBaseline, incT.earnBaseline),
    lbFlair: mergedFlair,
    lbFlairUnlocked: mergedOwned,
  };

  return { seasonBonusPoints, seasonTrack };
}

/** Shop reward keys `category\\0id` granted by season steps `[0, endExclusive)`. */
function seasonTrackRewardShopKeysThroughStep(endExclusive, seasonId) {
  const keys = new Set();
  const nodes = getSeasonClaimNodesForSeasonId(seasonId);
  const end = Math.min(CHESS_SEASON_MAX_NODES, Math.max(0, Math.floor(Number(endExclusive) || 0)));
  for (let i = 0; i < end; i++) {
    const node = nodes[i];
    if (!node || !Array.isArray(node.rewards)) continue;
    for (const r of node.rewards) {
      if (r && r.kind === 'shop' && r.category && r.id) {
        keys.add(String(r.category) + '\0' + String(r.id));
      }
    }
  }
  return keys;
}

/** Season gradient preset ids granted by steps `[0, endExclusive)` for a season id. */
function collectSeasonLbRowPresetIdsThroughStep(endExclusive, seasonId) {
  const out = [];
  const nodes = getSeasonClaimNodesForSeasonId(seasonId);
  const end = Math.min(CHESS_SEASON_MAX_NODES, Math.max(0, Math.floor(Number(endExclusive) || 0)));
  for (let i = 0; i < end; i++) {
    const node = nodes[i];
    if (!node || !Array.isArray(node.rewards)) continue;
    for (const r of node.rewards) {
      if (!r || r.kind !== 'lb_row_finish' || !Array.isArray(r.presets)) continue;
      for (const pid of r.presets) {
        const id = String(pid || '').trim();
        if (!/^[a-z0-9_]+$/.test(id)) continue;
        if (!Object.prototype.hasOwnProperty.call(LB_ROW_PRESET_MIN_NODES, id)) continue;
        out.push(id);
      }
    }
  }
  return uniqStrings(out);
}

/** Write earned season row gradients into `shopUnlocks.leaderboardRowColors` as `lbrow:<id>` (permanent). */
function grantSeasonLbRowPresetsToShopUnlocks(chess, presetIds) {
  const ids = uniqStrings((presetIds || []).map((x) => String(x || '').trim()).filter(Boolean));
  if (!ids.length) return false;
  const shop =
    chess.shopUnlocks && typeof chess.shopUnlocks === 'object' ? { ...chess.shopUnlocks } : {};
  const arr = Array.isArray(shop.leaderboardRowColors) ? [...shop.leaderboardRowColors] : [];
  let changed = false;
  for (const id of ids) {
    const tok = `lbrow:${id}`;
    if (!arr.includes(tok)) {
      arr.push(tok);
      changed = true;
    }
  }
  if (!changed) return false;
  shop.leaderboardRowColors = uniqStrings(arr);
  chess.shopUnlocks = ensureChessShopUnlockBasics(shop);
  return true;
}

function persistSeasonLbRowPresetsFromProgress(chess, seasonId, nodesCompleted) {
  const sid = String(seasonId || '').trim();
  if (!/^\d{4}-\d{2}$/.test(sid)) return false;
  const n = Math.min(CHESS_SEASON_MAX_NODES, Math.max(0, Math.floor(Number(nodesCompleted) || 0)));
  if (n <= 0) return false;
  return grantSeasonLbRowPresetsToShopUnlocks(chess, collectSeasonLbRowPresetIdsThroughStep(n, sid));
}

function backfillSeasonLbRowPresetsFromFinaleMilestones(chess, userData) {
  const notified = userData?.milestonesEmailNotified;
  if (!notified || typeof notified !== 'object') return false;
  let changed = false;
  for (const key of Object.keys(notified)) {
    const m = /^trifangx_season_finale_(\d{4}-\d{2})$/.exec(String(key));
    if (!m) continue;
    if (persistSeasonLbRowPresetsFromProgress(chess, m[1], CHESS_SEASON_MAX_NODES)) changed = true;
  }
  return changed;
}

/** Leaderboard flair tokens granted by those same steps (for removal on reset). */
function collectSeasonLbTokensThroughStep(endExclusive, seasonId) {
  const frames = new Set();
  const titles = new Set();
  const prefixes = new Set();
  const suffixes = new Set();
  const nodes = getSeasonClaimNodesForSeasonId(seasonId);
  const end = Math.min(CHESS_SEASON_MAX_NODES, Math.max(0, Math.floor(Number(endExclusive) || 0)));
  for (let i = 0; i < end; i++) {
    const node = nodes[i];
    if (!node || !Array.isArray(node.rewards)) continue;
    for (const r of node.rewards) {
      if (!r || typeof r !== 'object') continue;
      if (r.kind === 'lb_frame' && r.frame && CHESS_LB_FLAIR_FRAMES.has(String(r.frame))) {
        frames.add(String(r.frame));
      } else if (r.kind === 'lb_title' && r.title) {
        const t = String(r.title)
          .trim()
          .slice(0, 24)
          .replace(/[\u0000-\u001f\u007f]/g, '');
        if (t) titles.add(t);
      } else if (r.kind === 'lb_prefix' && r.prefix != null) {
        const p = [...String(r.prefix)].slice(0, 3).join('');
        if (p) prefixes.add(p);
      } else if (r.kind === 'lb_suffix' && r.suffix != null) {
        const s = [...String(r.suffix)].slice(0, 3).join('');
        if (s) suffixes.add(s);
      }
    }
  }
  return { frames, titles, prefixes, suffixes };
}

function ensureChessShopUnlockBasics(shop) {
  const o = shop && typeof shop === 'object' ? { ...shop } : {};
  const defaults = {
    boards: ['classic'],
    pieces: ['classic'],
    highlightColors: ['red'],
    arrowColors: ['red'],
    legalMoveDots: ['gray-circle'],
    themes: ['light'],
    timeControls: ['none'],
    leaderboardRowColors: [],
  };
  for (const [k, fallback] of Object.entries(defaults)) {
    const cur = Array.isArray(o[k]) ? o[k] : [];
    const merged = uniqStrings([...fallback, ...cur]);
    o[k] = merged.length ? merged : [...fallback];
  }
  if (!Array.isArray(o.checkmateEffects)) o.checkmateEffects = [];
  return o;
}

function removeSeasonShopRewardsFromChessShop(rawShop, keySet) {
  const shop = rawShop && typeof rawShop === 'object' ? { ...rawShop } : {};
  const cats = [
    'boards',
    'pieces',
    'highlightColors',
    'arrowColors',
    'legalMoveDots',
    'themes',
    'timeControls',
    'leaderboardRowColors',
  ];
  for (const cat of cats) {
    const arr = Array.isArray(shop[cat]) ? [...shop[cat]] : [];
    shop[cat] = arr.filter((id) => !keySet.has(cat + '\0' + String(id)));
  }
  const cm = Array.isArray(shop.checkmateEffects) ? [...shop.checkmateEffects] : [];
  shop.checkmateEffects = cm.filter((id) => !keySet.has('checkmateEffects\0' + String(id)));
  return ensureChessShopUnlockBasics(shop);
}

function shrinkLbFlairEquipsToOwned(rawFlair, owned) {
  const san = sanitizeChessLbFlair(rawFlair);
  const of = owned && typeof owned === 'object' ? owned : {};
  const frames = new Set(of.frames || []);
  const titles = new Set(of.titles || []);
  const prefixes = new Set(of.prefixes || []);
  const suffixes = new Set(of.suffixes || []);
  let frame = san.frame;
  if (frame && !frames.has(String(frame))) frame = null;
  let title = san.title;
  if (title && !titles.has(String(title))) title = null;
  let prefix = san.prefix;
  if (prefix && !prefixes.has(String(prefix))) prefix = '';
  let suffix = san.suffix;
  if (suffix && !suffixes.has(String(suffix))) suffix = '';
  return sanitizeChessLbFlair({ frame, title, prefix, suffix });
}

/** If equipped cosmetics are no longer unlocked, fall back to safe defaults. */
function sanitizeChessVisualSettingsAfterUnshop(chess) {
  const shop = chess.shopUnlocks && typeof chess.shopUnlocks === 'object' ? chess.shopUnlocks : {};
  if (!chess.settings || typeof chess.settings !== 'object') chess.settings = {};
  const s = chess.settings;
  const has = (cat, id) => (Array.isArray(shop[cat]) ? shop[cat] : []).includes(id);
  if (s.boardStyle && !has('boards', s.boardStyle)) s.boardStyle = 'classic';
  if (s.pieceStyle && !has('pieces', s.pieceStyle)) s.pieceStyle = 'classic';
  if (s.highlightColor && !has('highlightColors', s.highlightColor)) s.highlightColor = 'red';
  if (s.arrowColor && !has('arrowColors', s.arrowColor)) s.arrowColor = 'red';
  if (s.legalMoveDotStyle && !has('legalMoveDots', s.legalMoveDotStyle)) {
    s.legalMoveDotStyle = (shop.legalMoveDots && shop.legalMoveDots[0]) || 'gray-circle';
  }
  if (s.pageTheme && !has('themes', s.pageTheme)) s.pageTheme = 'light';
  const addons = s.checkmateAddons;
  if (Array.isArray(addons)) {
    s.checkmateAddons = addons.filter((x) => has('checkmateEffects', String(x)));
  }
}

function chessStatsSnapshot(chessBlock) {
  const ps = chessBlock?.stats?.playerStats || {};
  const w = Math.max(0, Number(ps.wins) || 0);
  const l = Math.max(0, Number(ps.losses) || 0);
  const dr = Math.max(0, Number(ps.draws) || 0);
  const games = w + l + dr;
  const points = Math.max(0, Number(chessBlock?.points) || 0);
  return { wins: w, losses: l, draws: dr, games, points };
}

/** "Last 7 days" leaderboard: include `gameHistory` entries with `savedAt` within this many ms of request time. */
const LEADERBOARD_RECENT_GAMES_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
/** Ignore client clocks up to this far ahead of the worker when scoring recent achievement unlocks. */
const LEADERBOARD_ACHIEVEMENT_MAX_FUTURE_SKEW_MS = 7 * 24 * 60 * 60 * 1000;

/** Career counters from a chess block only (no game-history aggregation). */
function chessCareerTotalsFromChessBlock(chess) {
  if (!chess || typeof chess !== 'object') {
    return {
      points: 0,
      wins: 0,
      losses: 0,
      draws: 0,
      captures: 0,
      checksGiven: 0,
      promotions: 0,
      castlingMoves: 0,
    };
  }
  const points = Math.max(0, Math.floor(Number(chess.points) || 0));
  const ps = chess.stats?.playerStats || {};
  const wins = Math.max(0, Number(ps.wins) || 0);
  const losses = Math.max(0, Number(ps.losses) || 0);
  const draws = Math.max(0, Number(ps.draws) || 0);
  const ltRaw = chess.stats?.lifetimeStats;
  const lt = ltRaw && typeof ltRaw === 'object' ? ltRaw : {};
  const captures = Math.max(0, Number(lt.totalCaptures) || 0);
  const checksGiven = Math.max(0, Number(lt.checksGiven) || 0);
  const promotions = Math.max(0, Number(lt.promotions) || 0);
  const castlingMoves = Math.max(0, Number(lt.castlingMoves) || 0);
  return { points, wins, losses, draws, captures, checksGiven, promotions, castlingMoves };
}

function gameHistoryRecordTimestampMs(rec) {
  if (!rec || rec.savedAt == null) return NaN;
  const t = Date.parse(String(rec.savedAt));
  return Number.isFinite(t) ? t : NaN;
}

function normalizeSanMoveForLeaderboardStats(raw) {
  return String(raw || '')
    .trim()
    .replace(/0-0-0/g, 'O-O-O')
    .replace(/0-0/g, 'O-O');
}

/** Normalize PGN-style results for leaderboard aggregation (spacing / unicode dashes). */
function normalizeLeaderboardGameResultKey(raw) {
  return String(raw || '')
    .trim()
    .replace(/[\u2013\u2014\u2212]/g, '-')
    .replace(/\s+/g, '');
}

/**
 * Dedupe rolling game history the same way as `mergeChessGameHistoryForSync` so the
 * last-7-days window cannot double-count the same finished game.
 */
function leaderboardHistoryRecordDedupeKey(r) {
  if (!r || typeof r !== 'object') return null;
  if (typeof r.id === 'string' && r.id.trim()) return r.id.trim();
  const sa = r.savedAt != null ? String(r.savedAt) : '';
  const h0 =
    Array.isArray(r.historySan) && r.historySan.length ? String(r.historySan[0]) : '';
  if (sa) {
    return `legacy:${sa}:${h0}:${normalizeLeaderboardGameResultKey(r.result)}:${String(r.playerColor || '')}`;
  }
  return null;
}

/**
 * Sum achievement points unlocked in the recent window using `chess.achievements[id]`
 * shaped as `{ at: epochMs, pts: number }`. Legacy `true` / missing times are skipped for points.
 */
function sumRecentAchievementPointsFromChess(chessBlock, windowMs, serverNow = Date.now()) {
  const cutoff = serverNow - windowMs;
  const raw = chessBlock?.achievements;
  let sum = 0;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return 0;
  for (const id of Object.keys(raw)) {
    const v = raw[id];
    if (!v || typeof v !== 'object' || Array.isArray(v)) continue;
    let at = Number(v.at);
    if (!Number.isFinite(at) && v.at != null) at = Date.parse(String(v.at));
    const pts = Number(v.pts);
    if (!Number.isFinite(at) || !Number.isFinite(pts)) continue;
    if (at < cutoff || at > serverNow + LEADERBOARD_ACHIEVEMENT_MAX_FUTURE_SKEW_MS) continue;
    sum += Math.max(0, Math.floor(pts));
  }
  return sum;
}

/**
 * Recent-window stats from synced `gameHistory` (games in window) plus achievement points
 * from `chess.achievements` unlock timestamps in the same window.
 */
function aggregateLeaderboardStatsFromRecentGames(chessBlock, windowMs, serverNow = Date.now()) {
  const cutoff = serverNow - windowMs;
  const futureCutoff = serverNow + LEADERBOARD_ACHIEVEMENT_MAX_FUTURE_SKEW_MS;
  const hist = Array.isArray(chessBlock?.gameHistory) ? chessBlock.gameHistory : [];
  let weekPoints = sumRecentAchievementPointsFromChess(chessBlock, windowMs, serverNow);
  let weekWins = 0;
  let weekLosses = 0;
  let weekDraws = 0;
  let weekCaptures = 0;
  let weekChecksGiven = 0;
  let weekPromotions = 0;
  let weekCastlingMoves = 0;

  const byKey = new Map();
  for (let hi = 0; hi < hist.length; hi++) {
    const rec = hist[hi];
    if (!rec || typeof rec !== 'object') continue;
    const ts = gameHistoryRecordTimestampMs(rec);
    if (!Number.isFinite(ts) || ts < cutoff || ts > futureCutoff) continue;
    const k = leaderboardHistoryRecordDedupeKey(rec);
    if (k) byKey.set(k, rec);
    else byKey.set(`noid:${hi}:${ts}`, rec);
  }

  for (const rec of byKey.values()) {
    const rk = normalizeLeaderboardGameResultKey(rec.result);
    const pcRaw = rec.playerColor != null ? String(rec.playerColor) : 'white';
    const pc = pcRaw.trim().toLowerCase();
    const isWhite = pc !== 'black' && pc !== 'b';
    if (rk === '1/2-1/2') weekDraws++;
    else if (rk === '1-0') {
      if (isWhite) weekWins++;
      else weekLosses++;
    } else if (rk === '0-1') {
      if (isWhite) weekLosses++;
      else weekWins++;
    } else continue;

    const sanList = Array.isArray(rec.historySan) ? rec.historySan : [];
    for (let i = 0; i < sanList.length; i++) {
      const isPlayerMove = isWhite ? i % 2 === 0 : i % 2 === 1;
      if (!isPlayerMove) continue;
      const raw = String(sanList[i] || '').trim();
      if (!raw) continue;
      const san = normalizeSanMoveForLeaderboardStats(raw);
      if (san.includes('x')) weekCaptures++;
      if (san.includes('=')) weekPromotions++;
      if (san === 'O-O' || san === 'O-O-O') weekCastlingMoves++;
      if (/\+$/.test(san) || /#$/.test(san)) weekChecksGiven++;
    }
  }

  const career = chessCareerTotalsFromChessBlock(chessBlock);
  weekWins = Math.min(weekWins, career.wins);
  weekLosses = Math.min(weekLosses, career.losses);
  weekDraws = Math.min(weekDraws, career.draws);

  const weekGames = weekWins + weekLosses + weekDraws;
  const weekDecisive = weekWins + weekLosses;
  const weekWinPct = weekDecisive > 0 ? (100 * weekWins) / weekDecisive : 0;

  return {
    weekPoints,
    weekWins,
    weekLosses,
    weekDraws,
    weekGames,
    weekWinPct,
    weekCaptures,
    weekChecksGiven,
    weekPromotions,
    weekCastlingMoves,
  };
}

/** Single KV document: `{ e: { [userId]: { u, p, t } }, updatedAt }` */
const CHESS_LEADERBOARD_KV_MAP_KEY = 'chess_career_points_lb_v1';

function sanitizeLeaderboardUsernameDisplay(raw) {
  let s = String(raw == null ? '' : raw).trim();
  if (!s) s = 'Player';
  s = s.replace(/[\u0000-\u001f\u007f]/g, '');
  if (s.length > 48) s = s.slice(0, 48);
  return s;
}

/** Strict `#rrggbb` (or `#rgb`) for leaderboard row backgrounds only (no `url()` / expressions). */
function sanitizeLeaderboardRowColorHex(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  let m = /^#([0-9a-fA-F]{6})$/.exec(s);
  if (m) return `#${m[1].toLowerCase()}`;
  m = /^#([0-9a-fA-F]{3})$/.exec(s);
  if (!m) return null;
  const a = m[1];
  return `#${a[0]}${a[0]}${a[1]}${a[1]}${a[2]}${a[2]}`.toLowerCase();
}

/** Keep in sync with `js/chess_lb_row.js` (basic swatches + preset ids / minNodes). */
const LB_ROW_BASIC_HEXES = new Set([
  '#ffffff',
  '#f8fafc',
  '#f1f5f9',
  '#e2e8f0',
  '#dbeafe',
  '#fef3c7',
  '#dcfce7',
  '#94a3b8',
]);

/** Season leaderboard row finishes: `lbrow:<id>` stored on account; min monthly nodes (current UTC season). */
const LB_ROW_PRESET_MIN_NODES = Object.freeze({
  emerald_glade: 4,
  glacier_ribbon: 4,
  violet_canopy: 7,
  moonlit_band: 7,
  finale_aurora: 10,
  golden_meadow: 4,
  coral_ribbon: 4,
  dusk_ember: 7,
  champagne_band: 7,
  solstice_finale: 10,
  pitch_grass: 4,
  stadium_lights: 4,
  victory_march: 7,
  cup_anthem: 7,
  world_cup_finale: 10,
});

/** Purchasable solid row tints (keep in sync with `js/chess_lb_row.js`). */
const LB_ROW_SHOP_CUSTOM_HEX_ID = 'lb_row_shop_custom_hex';
const LB_ROW_SHOP_SOLIDS = Object.freeze([
  { id: 'lb_row_shop_rose', hex: '#fb7185' },
  { id: 'lb_row_shop_coral_fire', hex: '#f97316' },
  { id: 'lb_row_shop_goldenrod', hex: '#ca8a04' },
  { id: 'lb_row_shop_forest_deep', hex: '#166534' },
  { id: 'lb_row_shop_teal_river', hex: '#0d9488' },
  { id: 'lb_row_shop_sapphire', hex: '#1d4ed8' },
  { id: 'lb_row_shop_amethyst', hex: '#7c3aed' },
  { id: 'lb_row_shop_magenta_pop', hex: '#c026d3' },
]);

const LB_ROW_SHOP_ID_TO_HEX = Object.freeze(
  Object.fromEntries(LB_ROW_SHOP_SOLIDS.map((r) => [r.id, r.hex]))
);

function leaderboardRowShopIdsFromChess(chess) {
  const shop = chess?.shopUnlocks && typeof chess.shopUnlocks === 'object' ? chess.shopUnlocks : {};
  const arr = shop.leaderboardRowColors;
  if (!Array.isArray(arr)) return [];
  return uniqStrings(arr.map((x) => String(x)));
}

function leaderboardRowHexAllowedForUser(hex, chess) {
  if (!hex) return false;
  if (LB_ROW_BASIC_HEXES.has(hex)) return true;
  const ids = leaderboardRowShopIdsFromChess(chess);
  if (ids.includes(LB_ROW_SHOP_CUSTOM_HEX_ID)) return true;
  for (let i = 0; i < ids.length; i++) {
    const mapped = LB_ROW_SHOP_ID_TO_HEX[ids[i]];
    if (mapped === hex) return true;
  }
  return false;
}

function leaderboardRowSeasonNodesAligned(chess) {
  const st = chess?.seasonTrack && typeof chess.seasonTrack === 'object' ? chess.seasonTrack : {};
  const sid = String(st.seasonId || '').trim();
  if (!/^\d{4}-\d{2}$/.test(sid) || sid !== utcChessSeasonIdNow()) return 0;
  return seasonTrackNodesCompletedFromChess(chess);
}

function leaderboardRowPresetPermanentlyUnlocked(chess, presetId) {
  const id = String(presetId || '').trim();
  if (!id) return false;
  const tok = `lbrow:${id}`;
  return leaderboardRowShopIdsFromChess(chess).includes(tok);
}

function parseLeaderboardRowStoredToken(raw) {
  if (raw == null) return null;
  const s = String(raw).trim();
  if (!s) return null;
  const low = s.toLowerCase();
  if (low.startsWith('lbrow:')) {
    const id = low.slice(6);
    if (!/^[a-z0-9_]+$/.test(id)) return null;
    if (!Object.prototype.hasOwnProperty.call(LB_ROW_PRESET_MIN_NODES, id)) return null;
    return { kind: 'preset', id };
  }
  const hex = sanitizeLeaderboardRowColorHex(s);
  if (!hex) return null;
  return { kind: 'hex', hex };
}

/** Returns normalized stored value (`#rrggbb` or `lbrow:<id>`) or null if not allowed / invalid. */
function sanitizeLeaderboardRowAppearance(raw, chess) {
  const p = parseLeaderboardRowStoredToken(raw);
  if (!p) return null;
  const n = leaderboardRowSeasonNodesAligned(chess);
  if (p.kind === 'hex') {
    if (!leaderboardRowHexAllowedForUser(p.hex, chess)) return null;
    return p.hex;
  }
  if (leaderboardRowPresetPermanentlyUnlocked(chess, p.id)) return `lbrow:${p.id}`;
  const need = LB_ROW_PRESET_MIN_NODES[p.id];
  if (n < need) return null;
  return `lbrow:${p.id}`;
}

async function readChessLeaderboardMap(kv) {
  if (!kv) return {};
  try {
    const raw = await kv.get(CHESS_LEADERBOARD_KV_MAP_KEY, 'json');
    if (!raw || typeof raw !== 'object') return {};
    const inner = raw.e;
    if (inner && typeof inner === 'object') return { ...inner };
    return {};
  } catch {
    return {};
  }
}

async function writeChessLeaderboardMap(kv, mapObj) {
  if (!kv) return;
  await kv.put(
    CHESS_LEADERBOARD_KV_MAP_KEY,
    JSON.stringify({ e: mapObj, updatedAt: Date.now() })
  );
}

async function upsertChessLeaderboardEntry(kv, userId, username, points) {
  if (!kv || !userId) return;
  const p = Math.max(0, Math.floor(Number(points) || 0));
  const u = sanitizeLeaderboardUsernameDisplay(username);
  const map = await readChessLeaderboardMap(kv);
  map[userId] = { u, p, t: Date.now() };
  await writeChessLeaderboardMap(kv, map);
}

async function removeChessLeaderboardUser(kv, userId) {
  if (!kv || !userId) return;
  const map = await readChessLeaderboardMap(kv);
  if (!map[userId]) return;
  delete map[userId];
  await writeChessLeaderboardMap(kv, map);
}

/** @typedef {{ username: string, points: number, wins: number, losses: number, draws: number, games: number, winPct: number, captures: number, checksGiven: number, promotions: number, castlingMoves: number }} LeaderboardStatsRow */

function extractChessLeaderboardStatsFromProfile(row) {
  if (!row || typeof row !== 'object') return null;
  const chess = row.games?.chess;
  const floorPs = playerStatsWithGameHistoryFloor(chess);
  const wins = floorPs.wins;
  const losses = floorPs.losses;
  const draws = floorPs.draws;
  const games = wins + losses + draws;
  const points = leaderboardCareerPointsFromChess(chess, games);
  const ltRaw = chess?.stats?.lifetimeStats;
  const lt = ltRaw && typeof ltRaw === 'object' ? ltRaw : {};
  const captures = Math.max(0, Number(lt.totalCaptures) || 0);
  const checksGiven = Math.max(0, Number(lt.checksGiven) || 0);
  const promotions = Math.max(0, Number(lt.promotions) || 0);
  const castlingMoves = Math.max(0, Number(lt.castlingMoves) || 0);
  const decisive = wins + losses;
  const winPct = decisive > 0 ? (100 * wins) / decisive : 0;
  const username = sanitizeLeaderboardUsernameDisplay(row.username);
  const rowColor = sanitizeLeaderboardRowAppearance(row.leaderboardRowColor, chess);
  const lbFlair = sanitizeChessLbFlair(chess?.seasonTrack?.lbFlair);

  const recent = aggregateLeaderboardStatsFromRecentGames(
    chess,
    LEADERBOARD_RECENT_GAMES_WINDOW_MS,
    Date.now()
  );
  let {
    weekPoints,
    weekWins,
    weekLosses,
    weekDraws,
    weekGames,
    weekWinPct,
    weekCaptures,
    weekChecksGiven,
    weekPromotions,
    weekCastlingMoves,
  } = recent;
  if (weekGames <= 0) weekPoints = 0;

  return {
    username,
    rowColor,
    points,
    wins,
    losses,
    draws,
    games,
    winPct,
    captures,
    checksGiven,
    promotions,
    castlingMoves,
    weekPoints,
    weekWins,
    weekLosses,
    weekDraws,
    weekGames,
    weekWinPct,
    weekCaptures,
    weekChecksGiven,
    weekPromotions,
    weekCastlingMoves,
    lbFlair,
  };
}

function leaderboardSortGetter(sortKey, mode = 'career') {
  const wk = mode === 'week';
  const getters = {
    points: (r) => (wk ? r.weekPoints : r.points),
    wins: (r) => (wk ? r.weekWins : r.wins),
    losses: (r) => (wk ? r.weekLosses : r.losses),
    draws: (r) => (wk ? r.weekDraws : r.draws),
    games: (r) => (wk ? r.weekGames : r.games),
    winPct: (r) => (wk ? r.weekWinPct : r.winPct),
    captures: (r) => (wk ? r.weekCaptures : r.captures),
    checks: (r) => (wk ? r.weekChecksGiven : r.checksGiven),
    promotions: (r) => (wk ? r.weekPromotions : r.promotions),
    castles: (r) => (wk ? r.weekCastlingMoves : r.castlingMoves),
  };
  return getters[sortKey] || getters.points;
}

function normalizeLeaderboardSortKey(raw) {
  const s = String(raw == null ? '' : raw)
    .trim()
    .toLowerCase();
  if (s === 'winpct' || s === 'win_pct') return 'winPct';
  const allowed = new Set([
    'points',
    'wins',
    'losses',
    'draws',
    'games',
    'captures',
    'checks',
    'promotions',
    'castles',
  ]);
  if (!allowed.has(s)) return 'points';
  return s;
}

function sortLeaderboardStatsRows(rows, sortKey, mode = 'career') {
  const key = normalizeLeaderboardSortKey(sortKey);
  const get = leaderboardSortGetter(key, mode);
  rows.sort((a, b) => {
    const va = Number(get(a));
    const vb = Number(get(b));
    const na = Number.isFinite(va) ? va : 0;
    const nb = Number.isFinite(vb) ? vb : 0;
    if (nb !== na) return nb > na ? 1 : -1;
    return a.username.localeCompare(b.username);
  });
}

function leaderboardPublicRow(r, index1, mode = 'career') {
  const wk = mode === 'week';
  return {
    rank: index1,
    username: r.username,
    rowColor: r.rowColor || null,
    lbFlair: r.lbFlair && typeof r.lbFlair === 'object' ? r.lbFlair : { frame: null, title: null, prefix: '', suffix: '' },
    points: wk ? r.weekPoints : r.points,
    wins: wk ? r.weekWins : r.wins,
    losses: wk ? r.weekLosses : r.losses,
    draws: wk ? r.weekDraws : r.draws,
    games: wk ? r.weekGames : r.games,
    winPct: Math.round((wk ? r.weekWinPct : r.winPct) * 100) / 100,
    captures: wk ? r.weekCaptures : r.captures,
    checksGiven: wk ? r.weekChecksGiven : r.checksGiven,
    promotions: wk ? r.weekPromotions : r.promotions,
    castlingMoves: wk ? r.weekCastlingMoves : r.castlingMoves,
  };
}

function buildChessLeaderboardPublicPayload(map, limit, sortKey) {
  const sk = normalizeLeaderboardSortKey(sortKey);
  const allRows = Object.entries(map || {}).map(([, v]) => ({
    username: sanitizeLeaderboardUsernameDisplay(typeof v?.u === 'string' ? v.u : ''),
    points: Math.max(0, Math.floor(Number(v?.p) || 0)),
    wins: 0,
    losses: 0,
    draws: 0,
    games: 0,
    winPct: 0,
    captures: 0,
    checksGiven: 0,
    promotions: 0,
    castlingMoves: 0,
  }));
  sortLeaderboardStatsRows(allRows, sk, 'career');
  const top = allRows.slice(0, limit);
  return {
    totalRanked: allRows.length,
    showing: top.length,
    rows: top.map((r, i) => leaderboardPublicRow(r, i + 1, 'career')),
    sort: sk,
    window: 'career',
  };
}

/** Subrequest safety: profile fetches per leaderboard request (each account = one DO fetch). */
const LEADERBOARD_MAX_PROFILE_FETCHES = 500;
/** Pages of `listUserAccountStubsAdminUnified` when walking every account stub. */
const LEADERBOARD_ENUM_MAX_PAGES = 250;

function userAccountStubIdString(stubOrEntry) {
  const stub =
    stubOrEntry && typeof stubOrEntry === 'object' && stubOrEntry.stub ? stubOrEntry.stub : stubOrEntry;
  try {
    if (stub && stub.id != null && typeof stub.id.toString === 'function') return String(stub.id.toString());
  } catch {
    /* ignore */
  }
  return '';
}

function unwrapUserAccountStub(stubOrEntry) {
  if (stubOrEntry && typeof stubOrEntry === 'object' && stubOrEntry.stub) return stubOrEntry.stub;
  return stubOrEntry;
}

async function enumerateAllUserAccountStubsForLeaderboard(env) {
  const stubs = [];
  const seen = new Set();
  let cursor;
  let pages = 0;
  let stoppedEarly = false;
  while (pages < LEADERBOARD_ENUM_MAX_PAGES) {
    pages++;
    const { stubs: pageStubs, nextListCursor, listError } = await listUserAccountStubsAdminUnified(env, 80, cursor);
    if (listError) throw listError;
    for (const entry of pageStubs) {
      const idStr = userAccountStubIdString(entry);
      if (!idStr || seen.has(idStr)) continue;
      seen.add(idStr);
      stubs.push(entry);
    }
    if (!nextListCursor) break;
    cursor = nextListCursor;
  }
  if (pages >= LEADERBOARD_ENUM_MAX_PAGES && cursor) stoppedEarly = true;
  return { stubs, stoppedEarly };
}

async function fetchChessLeaderboardRowFromStub(stubOrEntry) {
  const stub = unwrapUserAccountStub(stubOrEntry);
  try {
    const dataRes = await stub.fetch(new Request('http://do/getData', { method: 'GET' }));
    const row = await dataRes.json();
    return extractChessLeaderboardStatsFromProfile(row);
  } catch {
    return null;
  }
}

/**
 * Public leaderboard: one row per account (live chess career points from each UserAccount DO).
 * Same stub discovery as admin account directory. Caps profile fetches to stay within Worker limits.
 */
async function buildChessLeaderboardFromAllAccounts(env, limit, sortKey, mode = 'career') {
  const modeNorm = mode === 'week' ? 'week' : 'career';
  const { stubs: allStubs, stoppedEarly: enumStopped } = await enumerateAllUserAccountStubsForLeaderboard(env);
  const totalAccountsDiscovered = allStubs.length;
  let stubs = allStubs;
  let profileFetchCapHit = false;
  if (stubs.length > LEADERBOARD_MAX_PROFILE_FETCHES) {
    stubs = [...stubs]
      .sort((a, b) => userAccountStubIdString(a).localeCompare(userAccountStubIdString(b)))
      .slice(0, LEADERBOARD_MAX_PROFILE_FETCHES);
    profileFetchCapHit = true;
  }
  let rows = [];
  const batch = 10;
  for (let i = 0; i < stubs.length; i += batch) {
    const slice = stubs.slice(i, i + batch);
    const chunk = await Promise.all(slice.map((s) => fetchChessLeaderboardRowFromStub(s)));
    for (const r of chunk) {
      if (r) rows.push(r);
    }
  }
  sortLeaderboardStatsRows(rows, sortKey, modeNorm);
  const top = rows.slice(0, limit);
  const out = {
    totalRanked: rows.length,
    showing: top.length,
    rows: top.map((r, i) => leaderboardPublicRow(r, i + 1, modeNorm)),
    sort: normalizeLeaderboardSortKey(sortKey),
    source: 'accounts',
    window: modeNorm === 'week' ? 'week' : 'career',
  };
  if (enumStopped) out.partialEnumeration = true;
  if (profileFetchCapHit) {
    out.profileFetchCap = LEADERBOARD_MAX_PROFILE_FETCHES;
    out.totalAccountsDiscovered = totalAccountsDiscovered;
  }
  return out;
}

async function handleChessLeaderboardGet(request, env, corsHeaders) {
  const url = new URL(request.url);
  const rawLimit = parseInt(url.searchParams.get('limit') || '20000', 10);
  const limit = Math.min(50000, Math.max(1, Number.isFinite(rawLimit) ? rawLimit : 20000));
  const sortKey = normalizeLeaderboardSortKey(url.searchParams.get('sort'));
  const windowRaw = String(url.searchParams.get('window') || 'career')
    .trim()
    .toLowerCase();
  const isWeek =
    windowRaw === 'week' ||
    windowRaw === 'weekly' ||
    windowRaw === '7d' ||
    windowRaw === 'rolling';

  const jsonHeaders = {
    ...corsHeaders,
    'Content-Type': 'application/json',
    'Cache-Control': 'public, max-age=30',
  };

  if (env.USER_ACCOUNT) {
    try {
      const body = await buildChessLeaderboardFromAllAccounts(env, limit, sortKey, isWeek ? 'week' : 'career');
      return new Response(JSON.stringify({ ...body, configured: true }), {
        headers: jsonHeaders,
      });
    } catch (e) {
      console.error('leaderboard account scan failed', e?.message || e);
    }
  }

  if (!env.CHESS_LEADERBOARD_KV) {
    return new Response(
      JSON.stringify({
        totalRanked: 0,
        showing: 0,
        rows: [],
        sort: sortKey,
        configured: false,
        window: isWeek ? 'week' : 'career',
      }),
      {
        headers: jsonHeaders,
      }
    );
  }
  if (isWeek) {
    return new Response(
      JSON.stringify({
        configured: true,
        source: 'kv',
        window: 'week',
        weeklyUnavailable: true,
        totalRanked: 0,
        showing: 0,
        rows: [],
        sort: sortKey,
        message:
          'Recent gains need live account data (this host is in points-only backup mode). Use the full deployment with account access, or sync chess after upgrading so baselines can be stored.',
      }),
      {
        headers: jsonHeaders,
      }
    );
  }
  const map = await readChessLeaderboardMap(env.CHESS_LEADERBOARD_KV);
  const body = buildChessLeaderboardPublicPayload(map, limit, sortKey);
  return new Response(JSON.stringify({ ...body, configured: true, source: 'kv', kvOnlyStats: true }), {
    headers: jsonHeaders,
  });
}

async function persistAndSendChessMilestones(env, storage, userData, prevSnap, nextSnap) {
  const email = normalizeEmail(userData.email || '');
  if (!email || !isLikelyRealEmail(email)) return;
  if (userData.emailVerified === false) return;

  if (!userData.milestonesEmailNotified || typeof userData.milestonesEmailNotified !== 'object') {
    userData.milestonesEmailNotified = {};
  }
  const notified = userData.milestonesEmailNotified;
  const base = siteMarketingBase(env);
  const chessUrl = `${base}/chess_engine.html`;

  const tryOne = async (key, subject, html, text) => {
    if (notified[key]) return;
    try {
      await dispatchTransactionalEmail(env, { to: email, subject, html, text });
      notified[key] = Date.now();
      await storage.put('userData', userData);
    } catch (err) {
      const w = summarizeEmailSendError(err);
      console.error('Chess milestone email failed', key, w.code, w.message);
    }
  };

  for (const t of CHESS_MILESTONE_WIN_THRESHOLDS) {
    if (prevSnap.wins < t && nextSnap.wins >= t) {
      const key = `chess_wins_${t}`;
      const emailParts = buildChessMilestoneEmail({
        username: userData.username,
        kind: 'wins',
        threshold: t,
        stats: nextSnap,
        chessUrl,
      });
      await tryOne(key, emailParts.subject, emailParts.html, emailParts.text);
    }
  }

  for (const t of CHESS_MILESTONE_GAME_THRESHOLDS) {
    if (prevSnap.games < t && nextSnap.games >= t) {
      const key = `chess_games_${t}`;
      const emailParts = buildChessMilestoneEmail({
        username: userData.username,
        kind: 'games',
        threshold: t,
        stats: nextSnap,
        chessUrl,
      });
      await tryOne(key, emailParts.subject, emailParts.html, emailParts.text);
    }
  }

  /** Avoid many point-milestone emails when stored points were 0 but achievements already reflected a high total (one-time sync repair). */
  const suppressPointMilestoneBurst =
    prevSnap.points === 0 && nextSnap.points >= 1000;
  let pointMilestoneNotifiedDirty = false;
  for (const t of CHESS_MILESTONE_POINT_THRESHOLDS) {
    if (prevSnap.points < t && nextSnap.points >= t) {
      const key = `chess_points_${t}`;
      if (notified[key]) continue;
      if (suppressPointMilestoneBurst) {
        notified[key] = Date.now();
        pointMilestoneNotifiedDirty = true;
      } else {
        const emailParts = buildChessMilestoneEmail({
          username: userData.username,
          kind: 'points',
          threshold: t,
          stats: nextSnap,
          chessUrl,
        });
        await tryOne(key, emailParts.subject, emailParts.html, emailParts.text);
      }
    }
  }
  if (pointMilestoneNotifiedDirty) {
    await storage.put('userData', userData);
  }
}

/**
 * @param {object} [sendOptions] Optional From overrides (e.g. admin welcome preview uses broadcast sender).
 * @param {string} [sendOptions.fromAddr]
 * @param {string} [sendOptions.fromName]
 */
async function sendWelcomeGuideEmail(env, email, username, sendOptions = {}) {
  const safeName = String(username).replace(/[<>]/g, '');
  const safeNameHtml = escapeHtmlEmail(safeName);
  const base = siteMarketingBase(env);
  const gamesBase = gamesPublicBase(env);
  const img = `${base}/img`;
  const subject = 'Welcome to Ahrens Labs — start with Ahrens Games';
  const preheader = 'Your account is ready. Jump into Ahrens Games, TrifangX, and the rest of the labs — one login everywhere.';
  const homeUrl = `${base}/`;
  const dashUrl = `${base}/account-dashboard.html`;
  const chessUrl = `${base}/chess_engine.html`;
  const classifyUrl = `${base}/classify`;
  const digestUrl = `${base}/digest.html`;
  const deckUrl = `${base}/deck.html`;
  const tetherUrl = `${base}/tether.html`;
  const labsUrl = `${base}/labs.html`;
  const fantasyUrl = `${base}/ahrens-fantasy/`;
  const gamesLobbyUrl = `${gamesBase}/`;

  const gamesLogo = `${img}/ahrens-games-logo-official.png`;
  const labsLogo = `${img}/favicon.png`;
  const trifangLogo = `${img}/trifangx-logo.png`;
  const classifyLogo = `${img}/classify-logo-128.png`;
  const digestLogo = `${img}/digest-logo-128.png`;
  const deckLogo = `${img}/deck-logo-128.png`;
  const tetherLogo = `${img}/tether-logo.png`;

  const gameIcons = [
    { src: `${img}/dino-favicon-128.png`, alt: 'Dino Dynasty' },
    { src: `${img}/oakhaven-favicon-128.png`, alt: 'Oakhaven' },
    { src: `${img}/atlantis-favicon-128.png`, alt: 'Atlantis' },
    { src: `${img}/cauldron-favicon-128.png`, alt: 'Cauldron Lane' },
    { src: `${img}/heroes-favicon-128.png`, alt: 'Hero League' },
    { src: `${img}/masquerade-favicon-128.png`, alt: 'Masquerade' },
  ];

  const gameIconCells = gameIcons
    .map(
      (g) => `<td align="center" style="padding:4px 6px;">
        <img src="${g.src}" width="44" height="44" alt="${escapeHtmlEmail(g.alt)}" style="display:block;border:0;border-radius:10px;" />
      </td>`
    )
    .join('');

  const appTile = (href, logo, title, blurb) => `<td width="50%" valign="top" style="padding:6px;">
      <a href="${href}" style="text-decoration:none;color:#0f172a;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border:1px solid #dbeafe;border-radius:12px;background:#f8fbff;height:100%;">
          <tr>
            <td style="padding:14px 12px;text-align:center;">
              <img src="${logo}" width="52" height="52" alt="" style="display:block;margin:0 auto 8px auto;border:0;border-radius:12px;" />
              <p style="margin:0 0 6px 0;font-size:14px;font-weight:700;color:#1e3a8a;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">${title}</p>
              <p style="margin:0;font-size:12px;line-height:1.45;color:#64748b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">${blurb}</p>
            </td>
          </tr>
        </table>
      </a>
    </td>`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtmlEmail(subject)}</title>
</head>
<body style="margin:0;padding:0;background:linear-gradient(165deg,#0c4a6e 0%,#0f172a 55%,#1e3a8a 100%);">
  <div style="display:none;max-height:0;overflow:hidden;">${escapeHtmlEmail(preheader)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border-radius:16px;overflow:hidden;box-shadow:0 24px 60px rgba(15,23,42,.35);">
          <tr>
            <td style="padding:22px 24px 14px 24px;text-align:center;background:linear-gradient(120deg,#2563eb 0%,#0ea5e9 55%,#3b82f6 100%);">
              <img src="${labsLogo}" width="56" height="56" alt="Ahrens Labs" style="display:inline-block;border:0;border-radius:14px;background:#ffffff;padding:4px;" />
              <p style="margin:12px 0 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:#eff6ff;">Ahrens Labs</p>
            </td>
          </tr>
          <tr>
            <td style="padding:24px 24px 8px 24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
              <p style="margin:0 0 10px 0;font-size:22px;font-weight:800;line-height:1.25;color:#0f172a;">Welcome, ${safeNameHtml}</p>
              <p style="margin:0 0 10px 0;font-size:15px;line-height:1.6;color:#334155;"><strong style="color:#1d4ed8;">Ahrens Labs</strong> is a free home for games, tools, and learning — chess, board games, planners, flashcards, and small experiments — with one login and cloud saves so you can pick up on any device.</p>
              <p style="margin:0;font-size:14px;line-height:1.55;color:#64748b;">Start with <strong style="color:#2563eb;">Ahrens Games</strong> below, then explore the rest of your account whenever you want.</p>
            </td>
          </tr>

          <!-- Ahrens Games highlight -->
          <tr>
            <td style="padding:16px 20px 8px 20px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:linear-gradient(160deg,#0f172a 0%,#1e3a8a 45%,#1d4ed8 100%);border-radius:16px;border:1px solid #93c5fd;">
                <tr>
                  <td align="center" style="padding:28px 20px 12px 20px;">
                    <a href="${gamesLobbyUrl}" style="text-decoration:none;">
                      <img src="${gamesLogo}" width="220" alt="Ahrens Games" style="display:block;border:0;max-width:100%;height:auto;" />
                    </a>
                    <p style="margin:16px 0 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;line-height:1.55;color:#eff6ff;max-width:380px;">
                      Board games to play online with friends, pass-and-play on one device, or vs the computer. Your games sync to this account, and you can get turn reminders when it’s your move.
                    </p>
                    <p style="margin:10px 0 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:13px;line-height:1.45;color:#bfdbfe;max-width:380px;">
                      Includes Dino Dynasty, Oakhaven, Atlantis, Cauldron Lane, Hero League, Masquerade, and more at ahrensgames.com.
                    </p>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding:8px 12px 6px 12px;">
                    <table role="presentation" cellspacing="0" cellpadding="0" border="0"><tr>${gameIconCells}</tr></table>
                  </td>
                </tr>
                <tr>
                  <td align="center" style="padding:14px 20px 26px 20px;">
                    <a href="${gamesLobbyUrl}" style="display:inline-block;padding:14px 28px;background:#ffffff;color:#1d4ed8 !important;text-decoration:none;border-radius:999px;font-weight:800;font-size:15px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">Open Ahrens Games</a>
                    <p style="margin:12px 0 0 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:12px;line-height:1.45;color:#bfdbfe;">
                      <a href="${fantasyUrl}" style="color:#dbeafe;font-weight:600;">Ahrens Fantasy</a> — shared fantasy football leagues on the same login
                    </p>
                  </td>
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:18px 24px 6px 24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
              <p style="margin:0 0 4px 0;font-size:12px;font-weight:800;letter-spacing:.08em;text-transform:uppercase;color:#2563eb;">Also on your account</p>
              <p style="margin:0;font-size:13px;line-height:1.5;color:#64748b;">Each app below uses this same email and password.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:4px 14px 8px 14px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
                <tr>
                  ${appTile(chessUrl, trifangLogo, 'TrifangX', 'Play our chess engine, earn achievements and points, unlock cosmetics, and take on three daily challenges.')}
                  ${appTile(classifyUrl, classifyLogo, 'Classify', 'Plan courses, weekly blocks, and deadlines in one cloud-synced class planner.')}
                </tr>
                <tr>
                  ${appTile(digestUrl, digestLogo, 'Digest', 'Optional email for your teams’ schedules and headlines across major sports.')}
                  ${appTile(deckUrl, deckLogo, 'Deck', 'Build flashcard decks and keep them synced so you can study on any device.')}
                </tr>
                <tr>
                  ${appTile(tetherUrl, tetherLogo, 'Tether', 'Organize projects, tasks, and notes with shared lists when you need them.')}
                  ${appTile(labsUrl, labsLogo, 'Labs', 'Browse smaller experiments — language, music, coding toys, and other prototypes.')}
                </tr>
              </table>
            </td>
          </tr>

          <tr>
            <td style="padding:12px 24px 28px 24px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;text-align:center;">
              <a href="${dashUrl}" style="display:inline-block;padding:12px 22px;background:linear-gradient(135deg,#2563eb,#3b82f6);color:#ffffff !important;text-decoration:none;border-radius:10px;font-weight:700;font-size:14px;">Account dashboard</a>
              <p style="margin:14px 0 0 0;font-size:13px;line-height:1.5;color:#64748b;">Manage email preferences, password, and username from your dashboard.</p>
              <p style="margin:14px 0 0 0;font-size:12px;line-height:1.5;color:#94a3b8;">
                Questions? <a href="mailto:caleb@ahrenslabs.com" style="color:#2563eb;">caleb@ahrenslabs.com</a><br />
                <a href="${homeUrl}" style="color:#2563eb;">ahrenslabs.com</a> · <a href="${gamesLobbyUrl}" style="color:#64748b;">ahrensgames.com</a>
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `Hi ${safeName},`,
    '',
    'Welcome to Ahrens Labs.',
    'Ahrens Labs is a free home for games, tools, and learning — chess, board games, planners, flashcards, and small experiments — with one login and cloud saves on any device.',
    '',
    '★ Ahrens Games',
    'Board games online with friends, pass-and-play, or vs the computer. Games sync to this account; optional turn reminders when it’s your move.',
    'Titles include Dino Dynasty, Oakhaven, Atlantis, Cauldron Lane, Hero League, Masquerade, and more.',
    gamesLobbyUrl,
    `Ahrens Fantasy (same login): ${fantasyUrl}`,
    '',
    'Also on your account:',
    `• TrifangX — chess engine, achievements, shop, daily challenges — ${chessUrl}`,
    `• Classify — cloud class planner for courses and deadlines — ${classifyUrl}`,
    `• Digest — optional team schedules & headlines by email — ${digestUrl}`,
    `• Deck — flashcards that sync across devices — ${deckUrl}`,
    `• Tether — projects, tasks, and notes — ${tetherUrl}`,
    `• Labs — smaller experiments and toys — ${labsUrl}`,
    '',
    `Account dashboard (email prefs, password, username): ${dashUrl}`,
    '',
    'Questions: caleb@ahrenslabs.com',
  ].join('\n');

  const dispatchOpts = { to: email, subject, html, text };
  if (sendOptions.fromAddr) dispatchOpts.fromAddr = sendOptions.fromAddr;
  if (sendOptions.fromName != null && String(sendOptions.fromName).trim())
    dispatchOpts.fromName = String(sendOptions.fromName).trim();
  await dispatchTransactionalEmail(env, dispatchOpts);
}

async function sendAccountDeletedEmail(env, email, username) {
  if (!email) return;
  const safeName = String(username).replace(/[<>]/g, '');
  const safeNameHtml = escapeHtmlEmail(safeName);
  const base = sitePublicBase(env);
  let siteHostname = 'ahrenslabs.com';
  try {
    siteHostname = new URL(`${base}/`).hostname.replace(/^www\./, '') || siteHostname;
  } catch {
    /* keep default */
  }
  const siteHostHtml = escapeHtmlEmail(siteHostname);
  const subject = 'Your Ahrens Labs account was deleted';
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:linear-gradient(165deg,#0c4a6e 0%,#0f172a 50%,#14532d 100%);">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr><td align="center" style="padding:32px 14px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.35);">
        <tr>
          <td style="padding:28px 32px;background:linear-gradient(120deg,#0ea5e9 0%,#22c55e 100%);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
            <p style="margin:0;font-size:13px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#ecfeff;opacity:.95;">Ahrens Labs</p>
            <p style="margin:10px 0 0 0;font-size:26px;font-weight:900;line-height:1.2;color:#ffffff;">Account removed</p>
            <p style="margin:10px 0 0 0;font-size:15px;line-height:1.55;color:#ecfdf5;">This message confirms the deletion you started — cloud saves and profile data tied to this login are gone.</p>
          </td>
        </tr>
        <tr>
          <td style="padding:28px 32px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
            <p style="margin:0 0 14px 0;font-size:18px;font-weight:700;">Hi ${safeNameHtml},</p>
            <p style="margin:0 0 16px 0;font-size:15px;line-height:1.65;color:#334155;">Your <strong style="color:#0f172a;">Ahrens Labs</strong> account and associated cloud data have been <strong style="color:#b91c1c;">permanently deleted</strong> as requested.</p>
            <p style="margin:0 0 22px 0;font-size:15px;line-height:1.65;color:#334155;">If you did not initiate this, secure your inbox and reach out through the site — we take unexpected removals seriously.</p>
            <div style="text-align:center;margin:8px 0 0 0;">
              <a href="${base}/" style="display:inline-block;padding:14px 28px;background:linear-gradient(135deg,#0ea5e9,#16a34a);color:#ffffff !important;text-decoration:none;border-radius:999px;font-weight:800;font-size:15px;box-shadow:0 10px 24px rgba(14,165,233,.35);">Visit ${siteHostHtml}</a>
            </div>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text = [
    `Hi ${safeName},`,
    '',
    'Your Ahrens Labs account and associated cloud data have been permanently deleted.',
    'If you did not request this, secure your inbox and reach out via the website.',
    base + '/',
  ].join('\n');

  await dispatchTransactionalEmail(env, { to: email, subject, html, text });
}

const DECK_SHARE_ITEM_NOUNS = { card: 'card', stack: 'stack', deck: 'deck' };

async function sendDeckShareEmail(env, { to, recipientName, sharerName, itemType, itemName, recipientDeckId, recipientCardId, kind }) {
  if (!to) return;
  const isCopy = kind === 'copy';
  const noun = DECK_SHARE_ITEM_NOUNS[itemType] || 'item';
  const sharer = String(sharerName || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Someone';
  const recipient = String(recipientName || '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'there';
  const rawName = String(itemName || '').replace(/\s+/g, ' ').trim();
  const name = (rawName.length > 120 ? rawName.slice(0, 117) + '…' : rawName) || `Untitled ${noun}`;
  const base = sitePublicBase(env);
  let deckUrl = `${base}/deck.html`;
  if (recipientDeckId) {
    deckUrl += `#/decks/${encodeURIComponent(recipientDeckId)}`;
    if (recipientCardId) deckUrl += `/card/${encodeURIComponent(recipientCardId)}`;
  }
  const sharerHtml = escapeHtmlEmail(sharer);
  const recipientHtml = escapeHtmlEmail(recipient);
  const nameHtml = escapeHtmlEmail(name);
  const urlHtml = escapeHtmlEmail(deckUrl);
  const subject = isCopy
    ? `${sharer} sent you a copy of a ${noun} on Deck`
    : `${sharer} shared a ${noun} with you on Deck`;
  const heading = isCopy ? `You received a copy of a ${noun}` : `A ${noun} was shared with you`;
  const introHtml = isCopy
    ? `<strong style="color:#0f172a;">${sharerHtml}</strong> sent you a copy of a ${noun} on Deck. It's yours to edit, archive, or delete — your changes won't affect their version.`
    : `<strong style="color:#0f172a;">${sharerHtml}</strong> shared a ${noun} with you on Deck. You can view and edit it together — changes sync live.`;
  const introText = isCopy
    ? `${sharer} sent you a copy of a ${noun} on Deck: ${name}\nIt's yours to edit, archive, or delete — your changes won't affect their version.`
    : `${sharer} shared a ${noun} with you on Deck: ${name}`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:24px 14px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
        <tr>
          <td style="padding:22px 28px;background:linear-gradient(120deg,#4f46e5 0%,#6366f1 100%);">
            <p style="margin:0;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#e0e7ff;">Deck · Ahrens Labs</p>
            <p style="margin:8px 0 0 0;font-size:22px;font-weight:900;line-height:1.25;color:#ffffff;">${heading}</p>
          </td>
        </tr>
        <tr>
          <td style="padding:24px 28px;">
            <p style="margin:0 0 12px 0;font-size:16px;font-weight:700;">Hi ${recipientHtml},</p>
            <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;">${introHtml}</p>
            <div style="margin:0 0 22px 0;padding:14px 16px;background:#eef2ff;border:1px solid #c7d2fe;border-radius:12px;font-size:16px;font-weight:700;color:#3730a3;">${nameHtml}</div>
            <div style="text-align:center;">
              <a href="${urlHtml}" style="display:inline-block;padding:13px 26px;background:#4f46e5;color:#ffffff !important;text-decoration:none;border-radius:999px;font-weight:800;font-size:15px;">Open in Deck</a>
            </div>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text = [
    `Hi ${recipient},`,
    '',
    introText,
    '',
    `Open it here: ${deckUrl}`,
  ].join('\n');

  await dispatchTransactionalEmail(env, { to, subject, html, text });
}

async function sendDinoChallengeEmail(env, { to, recipientName, challengerName, mode, gameId }) {
  if (!to || !isLikelyRealEmail(to)) return;
  const challenger = String(challengerName || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Someone';
  const recipient = String(recipientName || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'there';
  const quick = mode === 'quick';
  const modeLine = quick
    ? 'Quick game: the invite expires in 90 seconds if you don’t answer, then up to 2 minutes per move once you accept — play it together while you’re both online.'
    : 'Long game: no time limit. Take your turn whenever you see it’s your move — it can run over days.';
  const gameUrl = `${gamesPublicBase(env)}/dino?game=${encodeURIComponent(gameId)}`;
  const challengerHtml = escapeHtmlEmail(challenger);
  const urlHtml = escapeHtmlEmail(gameUrl);
  const subject = `${challenger} challenged you to a game of Dino Dynasty`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:24px 14px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
        <tr>
          <td style="padding:22px 28px;background:linear-gradient(120deg,#2e7d32 0%,#558b2f 100%);">
            <p style="margin:0;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#dcedc8;">Dino Dynasty · Ahrens Labs</p>
            <p style="margin:8px 0 0 0;font-size:22px;font-weight:900;line-height:1.25;color:#ffffff;">🦖 You’ve been challenged!</p>
          </td>
        </tr>
        <tr>
          <td style="padding:24px 28px;">
            <p style="margin:0 0 12px 0;font-size:16px;font-weight:700;">Hi ${escapeHtmlEmail(recipient)},</p>
            <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;"><strong style="color:#0f172a;">${challengerHtml}</strong> challenged you to a game of Dino Dynasty.</p>
            <div style="margin:0 0 22px 0;padding:14px 16px;background:#f1f8e9;border:1px solid #c5e1a5;border-radius:12px;font-size:15px;font-weight:600;color:#33691e;">${escapeHtmlEmail(modeLine)}</div>
            <div style="text-align:center;">
              <a href="${urlHtml}" style="display:inline-block;padding:13px 26px;background:#2e7d32;color:#ffffff !important;text-decoration:none;border-radius:999px;font-weight:800;font-size:15px;">Accept or decline</a>
            </div>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text = [
    `Hi ${recipient},`,
    '',
    `${challenger} challenged you to a game of Dino Dynasty.`,
    modeLine,
    '',
    `Accept or decline here: ${gameUrl}`,
  ].join('\n');
  await dispatchTransactionalEmail(env, { to, subject, html, text });
}

async function sendFantasyInvitationEmail(env, {
  inviteeUserId,
  recipientName,
  inviterName,
  leagueName,
  teamName,
}) {
  const account = env.USER_ACCOUNT.get(env.USER_ACCOUNT.idFromName(inviteeUserId));
  const response = await account.fetch(new Request('http://account.internal/getData'));
  if (!response.ok) throw new Error('Could not load the invited manager account.');
  const profile = await response.json();
  const to = normalizeEmail(profile?.email || '');
  if (!to || !isLikelyRealEmail(to)) return;

  const recipient = String(profile.username || recipientName || 'there').replace(/\s+/g, ' ').trim().slice(0, 40);
  const inviter = String(inviterName || 'A league commissioner').replace(/\s+/g, ' ').trim().slice(0, 40);
  const league = String(leagueName || 'Ahrens Fantasy league').replace(/\s+/g, ' ').trim().slice(0, 60);
  const team = String(teamName || 'a team').replace(/\s+/g, ' ').trim().slice(0, 60);
  const fantasyUrl = `${sitePublicBase(env)}/ahrens-fantasy/`;
  const subject = `You’re invited to ${league} on Ahrens Fantasy`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:24px 14px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
        <tr><td style="padding:22px 28px;background:linear-gradient(120deg,#0f766e 0%,#155e75 100%);">
          <p style="margin:0;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#ccfbf1;">Ahrens Fantasy · Ahrens Labs</p>
          <p style="margin:8px 0 0;font-size:22px;font-weight:900;line-height:1.25;color:#ffffff;">You’ve been invited to a league!</p>
        </td></tr>
        <tr><td style="padding:24px 28px;">
          <p style="margin:0 0 12px;font-size:16px;font-weight:700;">Hi ${escapeHtmlEmail(recipient)},</p>
          <p style="margin:0 0 20px;font-size:15px;line-height:1.6;color:#334155;"><strong>${escapeHtmlEmail(inviter)}</strong> invited you to manage <strong>${escapeHtmlEmail(team)}</strong> in <strong>${escapeHtmlEmail(league)}</strong>. Open Ahrens Fantasy to accept or decline the invitation.</p>
          <div style="text-align:center;">
            <a href="${escapeHtmlEmail(fantasyUrl)}" style="display:inline-block;padding:13px 26px;background:#0f766e;color:#ffffff !important;text-decoration:none;border-radius:999px;font-weight:800;font-size:15px;">Open Ahrens Fantasy</a>
          </div>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text = [
    `Hi ${recipient},`,
    '',
    `${inviter} invited you to manage ${team} in ${league}.`,
    'Open Ahrens Fantasy to accept or decline the invitation:',
    fantasyUrl,
  ].join('\n');
  await dispatchTransactionalEmail(env, { to, subject, html, text });
}

async function sendLabChallengeEmail(env, { to, recipientName, challengerName, gameId, mode, title, page }) {
  if (!to || !isLikelyRealEmail(to)) return;
  const challenger = String(challengerName || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Someone';
  const recipient = String(recipientName || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'there';
  const gameTitle = String(title || 'a board game').slice(0, 60);
  const gamePage = String(page || '').replace(/[^a-z0-9._-]/gi, '').replace(/^ahrens-games$/, '');
  const gameUrl = `${gamesPublicBase(env)}/${gamePage}?game=${encodeURIComponent(gameId)}`;
  const urlHtml = escapeHtmlEmail(gameUrl);
  const quick = mode === 'quick';
  const pace = quick
    ? 'It’s a quick game: the invite expires in 90 seconds if you don’t answer. Once you accept, each turn has a 2-minute clock — play while you’re both online.'
    : 'There’s no time limit — take your turn whenever you see it’s your move.';
  const subject = `${challenger} challenged you to ${quick ? 'a quick game of ' : ''}${gameTitle}`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:24px 14px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
        <tr>
          <td style="padding:22px 28px;background:linear-gradient(120deg,#0f766e 0%,#155e75 100%);">
            <p style="margin:0;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#ccfbf1;">${escapeHtmlEmail(gameTitle)} · Ahrens Labs</p>
            <p style="margin:8px 0 0 0;font-size:22px;font-weight:900;line-height:1.25;color:#ffffff;">You’ve been challenged!</p>
          </td>
        </tr>
        <tr>
          <td style="padding:24px 28px;">
            <p style="margin:0 0 12px 0;font-size:16px;font-weight:700;">Hi ${escapeHtmlEmail(recipient)},</p>
            <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;"><strong style="color:#0f172a;">${escapeHtmlEmail(challenger)}</strong> challenged you to a game of ${escapeHtmlEmail(gameTitle)}. ${pace}</p>
            <div style="text-align:center;">
              <a href="${urlHtml}" style="display:inline-block;padding:13px 26px;background:#0f766e;color:#ffffff !important;text-decoration:none;border-radius:999px;font-weight:800;font-size:15px;">Accept or decline</a>
            </div>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text = [
    `Hi ${recipient},`,
    '',
    `${challenger} challenged you to a game of ${gameTitle}.`,
    pace,
    '',
    `Accept or decline here: ${gameUrl}`,
  ].join('\n');
  await dispatchTransactionalEmail(env, { to, subject, html, text });
}

async function sendHearthholdChallengeEmail(env, { to, recipientName, challengerName, gameId, mode }) {
  if (!to || !isLikelyRealEmail(to)) return;
  const challenger = String(challengerName || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'Someone';
  const recipient = String(recipientName || '').replace(/\s+/g, ' ').trim().slice(0, 40) || 'there';
  const gameUrl = `${gamesPublicBase(env)}/oakhaven?game=${encodeURIComponent(gameId)}`;
  const urlHtml = escapeHtmlEmail(gameUrl);
  const quick = mode === 'quick';
  const pace = quick
    ? 'It’s a quick game: the invite expires in 90 seconds if you don’t answer. Once you accept, each turn has a 2-minute clock — play while you’re both online.'
    : 'There’s no time limit — take your turn whenever you see it’s your move.';
  const subject = `${challenger} challenged you to ${quick ? 'a quick game of ' : ''}Oakhaven`;
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:24px 14px;background:#f8fafc;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr><td align="center">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e8f0;border-radius:16px;overflow:hidden;">
        <tr>
          <td style="padding:22px 28px;background:linear-gradient(120deg,#5d4037 0%,#8d6e63 100%);">
            <p style="margin:0;font-size:12px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#ffe0b2;">Oakhaven · Ahrens Labs</p>
            <p style="margin:8px 0 0 0;font-size:22px;font-weight:900;line-height:1.25;color:#ffffff;">🏰 You’ve been challenged!</p>
          </td>
        </tr>
        <tr>
          <td style="padding:24px 28px;">
            <p style="margin:0 0 12px 0;font-size:16px;font-weight:700;">Hi ${escapeHtmlEmail(recipient)},</p>
            <p style="margin:0 0 16px 0;font-size:15px;line-height:1.6;color:#334155;"><strong style="color:#0f172a;">${escapeHtmlEmail(challenger)}</strong> challenged you to a game of Oakhaven. ${pace}</p>
            <div style="text-align:center;">
              <a href="${urlHtml}" style="display:inline-block;padding:13px 26px;background:#5d4037;color:#ffffff !important;text-decoration:none;border-radius:999px;font-weight:800;font-size:15px;">Accept or decline</a>
            </div>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text = [
    `Hi ${recipient},`,
    '',
    `${challenger} challenged you to a game of Oakhaven. ${pace}`,
    '',
    `Accept or decline here: ${gameUrl}`,
  ].join('\n');
  await dispatchTransactionalEmail(env, { to, subject, html, text });
}

function escapeHtmlEmail(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatDailyDigestLines(challengeIds) {
  const lines = [];
  for (const id of challengeIds) {
    const c = DAILY_CHALLENGE_CARD_INFO[id];
    if (c) {
      lines.push(`• ${c.name} (${c.points} pts) — ${c.desc}`);
    } else {
      const hint = DAILY_CHALLENGE_DIGEST_BLURBS[id];
      lines.push(
        hint ? `• ${hint} — open TrifangX for today’s full challenge list.` : `• Daily challenge — open TrifangX for details.`
      );
    }
  }
  return lines.join('\n');
}

/** Achievement-modal-style card — full width row (no internal challenge ids shown). */
function digestChallengeCardHtml(challengeId) {
  const c = DAILY_CHALLENGE_CARD_INFO[challengeId];
  const name = escapeHtmlEmail(c ? c.name : 'Daily challenge');
  const desc = escapeHtmlEmail(
    c ? c.desc : DAILY_CHALLENGE_DIGEST_BLURBS[challengeId] || 'Open TrifangX in the All Achievements list for full details.'
  );
  const pointsHtml =
    c && typeof c.points === 'number'
      ? `<div style="display:inline-block;margin-top:10px;padding:6px 12px;border-radius:999px;background:linear-gradient(90deg,#fef3c7,#fde68a);font-size:13px;font-weight:800;color:#b45309;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">${c.points} pts</div>`
      : '';
  return `<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="border-radius:14px;overflow:hidden;box-shadow:0 8px 24px rgba(15,23,42,0.08);">
<tr><td style="width:5px;background:linear-gradient(180deg,#f97316,#ea580c,#fbbf24);line-height:0;font-size:0;">&nbsp;</td>
<td style="padding:18px 20px 18px 18px;background:#ffffff;border:1px solid #e2e8f0;border-left:none;border-radius:0 14px 14px 0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica Neue,Arial,sans-serif;">
<div style="font-size:17px;font-weight:800;color:#0f172a;line-height:1.25;margin:0 0 8px 0;">${name}</div>
<div style="font-size:14px;color:#64748b;line-height:1.5;margin:0;">${desc}</div>
${pointsHtml}
<div style="font-size:13px;color:#2563eb;font-weight:700;margin-top:12px;">Track in TrifangX → All Achievements</div>
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="margin-top:10px;"><tr><td style="height:5px;background:linear-gradient(90deg,#fed7aa,#fdba74,#fcd34d);border-radius:4px;line-height:5px;font-size:0;">&nbsp;</td></tr></table>
</td></tr></table>`;
}

function digestDailyChallengesSectionHtml(challengeIds) {
  const raw = Array.isArray(challengeIds) ? challengeIds.filter((x) => typeof x === 'string' && x) : [];
  const ids = raw.slice(0, 3);
  const cardRows = ids
    .map(
      (id) =>
        `<tr><td style="padding:0 0 16px 0;">${digestChallengeCardHtml(id)}</td></tr>`
    )
    .join('');
  return `<tr>
<td style="padding:14px 32px 12px 32px;text-align:center;background:linear-gradient(180deg,#fff7ed 0%,#ffffff 100%);border-bottom:2px solid #fb923c;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
<h2 style="margin:0 0 6px 0;font-size:22px;font-weight:900;background:linear-gradient(90deg,#c2410c,#ea580c,#d97706);-webkit-background-clip:text;background-clip:text;color:#c2410c;line-height:1.2;">⚡ Daily challenges</h2>
<div style="color:#9a3412;font-size:14px;line-height:1.45;font-weight:600;">Three fresh goals — every calendar day</div>
</td>
</tr>
<tr>
<td style="padding:14px 28px 10px 28px;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${cardRows}</table>
</td>
</tr>`;
}

function dailyDigestSubscriberKey(userId) {
  return `sub:${userId}`;
}

async function getDailyDigestSubscriber(env, userId) {
  if (!env.DAILY_DIGEST_KV || !userId) return null;
  try {
    const raw = await env.DAILY_DIGEST_KV.get(dailyDigestSubscriberKey(userId), 'json');
    return raw && typeof raw === 'object' ? raw : null;
  } catch {
    return null;
  }
}

async function dailyDigestAlreadySentToday(env, userId, digestYmd, email) {
  if (!digestYmd) return false;
  const em = normalizeEmail(email || '');
  if (em && env.DAILY_DIGEST_KV) {
    const emailKey = `digest-email:${em}:${digestYmd}`;
    const hit = await env.DAILY_DIGEST_KV.get(emailKey);
    if (hit) return true;
  }
  if (!userId) return false;
  const sub = await getDailyDigestSubscriber(env, userId);
  return !!(sub && sub.lastDigestLocalYmd === digestYmd);
}

async function markDailyDigestSentToday(env, userId, { email, username }, digestYmd) {
  if (!env.DAILY_DIGEST_KV || !digestYmd) return;
  const em = normalizeEmail(email || '');
  if (em) {
    await env.DAILY_DIGEST_KV.put(`digest-email:${em}:${digestYmd}`, String(Date.now()), {
      expirationTtl: 172800,
    });
  }
  if (!userId) return;
  const prev = (await getDailyDigestSubscriber(env, userId)) || {};
  await env.DAILY_DIGEST_KV.put(
    dailyDigestSubscriberKey(userId),
    JSON.stringify({
      email: email != null ? email : prev.email,
      username: username != null ? username : prev.username || 'there',
      lastDigestLocalYmd: digestYmd,
    })
  );
}

/** Reserve today's digest slot before sending (rollback on failure). */
async function reserveDailyDigestSend(env, { userId, email, username, digestYmd }) {
  if (!env.DAILY_DIGEST_KV) return { ok: true };
  const ymd = digestYmd;
  const em = normalizeEmail(email || '');
  if (!em || !ymd) return { ok: false, reason: 'invalid' };

  if (await dailyDigestAlreadySentToday(env, userId, ymd, em)) {
    return { ok: false, reason: 'already_today' };
  }

  const prevSub = userId ? await getDailyDigestSubscriber(env, userId) : null;
  const prevLast =
    prevSub && typeof prevSub.lastDigestLocalYmd === 'string' ? prevSub.lastDigestLocalYmd : undefined;

  await env.DAILY_DIGEST_KV.put(`digest-email:${em}:${ymd}`, 'reserved', { expirationTtl: 172800 });
  if (userId) {
    await markDailyDigestSentToday(env, userId, { email: em, username }, ymd);
  }

  return { ok: true, email: em, prevLast, userId: userId || null };
}

async function rollbackDailyDigestReservation(env, reservation, digestYmd) {
  if (!env.DAILY_DIGEST_KV || !reservation || !reservation.ok) return;
  const em = reservation.email;
  if (em && digestYmd) {
    await env.DAILY_DIGEST_KV.delete(`digest-email:${em}:${digestYmd}`);
  }
  if (reservation.userId) {
    const prev = await getDailyDigestSubscriber(env, reservation.userId);
    await env.DAILY_DIGEST_KV.put(
      dailyDigestSubscriberKey(reservation.userId),
      JSON.stringify({
        email: prev?.email || em,
        username: prev?.username || 'there',
        lastDigestLocalYmd: reservation.prevLast,
      })
    );
  }
}

/** At most one digest per subscriber per UTC calendar day (unless skipDedupe). */
async function sendDailyDigestOncePerDay(env, opts) {
  const {
    userId,
    email,
    username,
    challengeIds,
    digestYmd,
    instant = false,
    skipDedupe = false,
  } = opts;
  if (!email || typeof email !== 'string') return { sent: false, reason: 'no_email' };
  const ymd = digestYmd || utcDateString(new Date());
  const em = normalizeEmail(email);

  let reservation = null;
  if (!skipDedupe) {
    if (await dailyDigestAlreadySentToday(env, userId, ymd, em)) {
      return { sent: false, reason: 'already_today' };
    }
    reservation = await reserveDailyDigestSend(env, { userId, email: em, username, digestYmd: ymd });
    if (!reservation.ok) {
      return { sent: false, reason: reservation.reason || 'already_today' };
    }
  }

  try {
    await sendDailyDigestEmail(env, { email: em, username }, challengeIds, {
      instant,
      digestDate: ymd,
    });
    return { sent: true };
  } catch (e) {
    if (reservation) {
      await rollbackDailyDigestReservation(env, reservation, ymd);
    }
    throw e;
  }
}

async function tryAcquireDailyDigestCronLock(env, digestYmd) {
  if (!env.DAILY_DIGEST_KV || !digestYmd) return true;
  const lockKey = `digest-cron-lock:${digestYmd}`;
  const hit = await env.DAILY_DIGEST_KV.get(lockKey);
  if (hit) return false;
  await env.DAILY_DIGEST_KV.put(lockKey, String(Date.now()), { expirationTtl: 90000 });
  return true;
}

/** @returns {Promise<boolean>} true if an email was sent */
async function sendDailyDigestEmail(env, { email, username }, challengeIds, options = {}) {
  if (!email || typeof email !== 'string') return false;
  const instant = options.instant === true;
  const digestYmd = options.digestDate || utcDateString(new Date());
  const dateLabel = formatDigestSubjectDate(digestYmd);
  const safeName = String(username || 'there').replace(/[<>]/g, '');
  const safeNameHtml = escapeHtmlEmail(safeName);
  const base = siteMarketingBase(env);
  const emailInnerMax = '720px';
  const chessUrl = `${base}/chess_engine.html`;
  const dashUrl = `${base}/account-dashboard.html`;
  const instantBanner = instant
    ? `<tr><td style="padding:0 36px 18px 36px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;"><p style="margin:0;padding:16px 18px;background:linear-gradient(90deg,#fef9c3,#ffedd5);border-radius:12px;border-left:5px solid #ea580c;font-size:14px;line-height:1.55;color:#9a3412;box-shadow:0 4px 14px rgba(234,88,12,0.15);"><strong style="color:#c2410c;">On-demand</strong> — you requested today’s list from your account dashboard.</p></td></tr>`
    : '';
  const preheader = `Today’s three TrifangX daily challenges — play in the chess engine.`;

  const dailySectionInner = digestDailyChallengesSectionHtml(challengeIds);

  const subject = instant
    ? `Your TrifangX daily challenges — ${dateLabel}`
    : `TrifangX daily challenges — ${dateLabel}`;

  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:linear-gradient(165deg,#431407 0%,#0f172a 55%,#1e3a8a 100%);">
  <div style="display:none;max-height:0;overflow:hidden;">${preheader}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="background:transparent;">
    <tr>
      <td align="center" style="padding:24px 12px;">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:${emailInnerMax};width:100%;background:#ffffff;border-radius:18px;overflow:hidden;box-shadow:0 24px 56px rgba(0,0,0,0.38);border:1px solid rgba(255,255,255,0.08);">
          <tr>
            <td style="background:linear-gradient(120deg,#ea580c 0%,#c2410c 35%,#1e293b 90%);padding:28px 36px;text-align:left;">
              <p style="margin:0 0 4px 0;font-family:Georgia,serif;font-size:21px;font-weight:800;color:#fffbeb;text-shadow:0 2px 12px rgba(0,0,0,0.25);">Today’s TrifangX dailies</p>
              <p style="margin:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:14px;color:#ffedd5;line-height:1.5;">Three rotating achievements — <strong style="color:#ffffff;">new set every day</strong></p>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 36px 10px 36px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
              <p style="margin:0 0 8px 0;font-size:17px;font-weight:700;color:#0f172a;">Hi ${safeNameHtml},</p>
              <p style="margin:0;font-size:15px;line-height:1.65;color:#475569;">Here are today’s three TrifangX daily challenges. You can <strong style="color:#0f172a;">complete them in any order</strong> — each counts as soon as you finish it.</p>
            </td>
          </tr>
          ${instantBanner}
          <tr>
            <td style="padding:0;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">${dailySectionInner}</table>
            </td>
          </tr>
          <tr>
            <td style="padding:10px 36px 32px 36px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;" align="center">
              <a href="${chessUrl}" style="display:inline-block;padding:15px 34px;background:linear-gradient(135deg,#f97316,#ea580c,#dc2626);color:#ffffff !important;text-decoration:none;border-radius:999px;font-weight:800;font-size:15px;box-shadow:0 12px 28px rgba(234,88,12,0.35);">Open TrifangX</a>
              <p style="margin:16px 0 0 0;font-size:13px;line-height:1.55;color:#64748b;">Manage the daily roundup in <a href="${dashUrl}" style="color:#2563eb;font-weight:600;">account settings</a>.</p>
            </td>
          </tr>
          <tr>
            <td style="padding:18px 36px 24px 36px;background:#f8fafc;border-top:1px solid #e2e8f0;text-align:center;font-size:12px;color:#64748b;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
              <a href="${base}/" style="color:#64748b;text-decoration:none;">ahrenslabs.com</a> · TrifangX
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const text = [
    `Hi ${safeName},`,
    '',
    instant ? '(Sent on request from your account dashboard.)' : '(Daily TrifangX challenge roundup.)',
    '',
    `Today’s three challenges (complete in any order):`,
    formatDailyDigestLines(challengeIds),
    '',
    `Play: ${chessUrl}`,
    `Dashboard: ${dashUrl}`,
    '',
    instant ? '' : 'You turned on the daily challenge email in account settings.',
  ]
    .filter(Boolean)
    .join('\n');

  const standaloneHeaders = buildStandaloneEmailHeaders(env, {
    kind: 'trifangx-daily',
    digestYmd,
  });
  await dispatchTransactionalEmail(env, { to: email, subject, html, text, headers: standaloneHeaders });
  return true;
}

async function handleScheduledCron(event, env) {
  if (!env.DAILY_DIGEST_KV) {
    console.log('scheduled: DAILY_DIGEST_KV not bound, skipping digest');
    return;
  }
  const cronExpr = event && typeof event.cron === 'string' ? event.cron : '';
  const scheduledMs =
    event && typeof event.scheduledTime === 'number' && Number.isFinite(event.scheduledTime)
      ? event.scheduledTime
      : Date.now();
  const scheduledAt = new Date(scheduledMs);
  const target = getDigestSendUtcHM(env);
  const utcHour = scheduledAt.getUTCHours();
  const utcMinute = scheduledAt.getUTCMinutes();
  /** Allow only the configured send minute (Cloudflare cron is 0 7 * * *). */
  const gateOk = utcHour === target.hour && utcMinute === target.minute;
  if (!gateOk) {
    console.log('Daily digest cron skip — not digest send window (UTC)', {
      utcHour,
      utcMinute,
      target,
      cron: cronExpr,
      scheduledMs,
    });
    return;
  }

  const digestYmd = utcDateString(scheduledAt);
  if (!(await tryAcquireDailyDigestCronLock(env, digestYmd))) {
    console.log('Daily digest cron skip — already ran for UTC date', { digestYmd, cron: cronExpr });
    return;
  }
  let cursor;
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  do {
    const list = await env.DAILY_DIGEST_KV.list({ prefix: 'sub:', cursor });
    for (const { name } of list.keys) {
      try {
        const raw = await env.DAILY_DIGEST_KV.get(name, 'json');
        if (!raw || typeof raw.email !== 'string') continue;

        const userIdFromKey = name.startsWith('sub:') ? name.slice(4) : '';
        if (!userIdFromKey) {
          skipped++;
          continue;
        }

        if (raw.lastDigestLocalYmd === digestYmd) {
          skipped++;
          continue;
        }

        try {
          const profile = await fetchUserAccountDataById(env, userIdFromKey);
          if (!profile) {
            skipped++;
            continue;
          }
          if (!shouldReceiveDailyChallengeDigest(profile)) {
            await env.DAILY_DIGEST_KV.delete(name);
            skipped++;
            continue;
          }
          const liveEmail = normalizeEmail(profile.email || raw.email || '');
          if (!liveEmail || !isLikelyRealEmail(liveEmail)) {
            await env.DAILY_DIGEST_KV.delete(name);
            skipped++;
            continue;
          }
          raw.email = liveEmail;
          if (profile.username) raw.username = profile.username;
          await syncDailyDigestKvSubscriber(env, userIdFromKey, profile);
        } catch (profileErr) {
          skipped++;
          console.error('Digest cron profile load failed', userIdFromKey, profileErr?.message || profileErr);
          continue;
        }

        const ids = getDailyChallengeIdsForUtcDate(digestYmd);
        const result = await sendDailyDigestOncePerDay(env, {
          userId: userIdFromKey || undefined,
          email: raw.email,
          username: raw.username,
          challengeIds: ids,
          digestYmd,
        });
        if (!result.sent) {
          skipped++;
          continue;
        }
        sent++;
      } catch (e) {
        failed++;
        console.error('Digest send failed', name, e?.message || e);
      }
    }
    cursor = list.list_complete ? undefined : list.cursor;
  } while (cursor);
  console.log('Daily digest cron', {
    sent,
    failed,
    skipped,
    cron: cronExpr,
    digestDate: digestYmd,
    digestUtcHM: `${target.hour}:${String(target.minute).padStart(2, '0')}`,
  });
}

/** Keep each cron tick under Workers CPU — remaining due subscribers retry next quarter-hour. */
const SPORTS_DIGEST_MAX_SENDS_PER_TICK = 1;

/** Digest — KV-first schedule match; one UserAccount DO read per actual send only. */
async function handleSportsDigestScheduledCron(event, env) {
  if (!env.SPORTS_DIGEST_KV) {
    console.log('sports-digest cron: SPORTS_DIGEST_KV not bound');
    return;
  }
  const cronExpr = event && typeof event.cron === 'string' ? event.cron : '';
  if (cronExpr && cronExpr !== SPORTS_DIGEST_QUARTER_CRON) {
    return;
  }
  const tick = getSportsDigestCronTick(event);
  if (!tick) return;

  let cursor;
  let skipped = 0;
  let noMatch = 0;
  const candidates = [];

  // Phase 1: cheap KV scan — collect due subscribers (exact slot or today's missed catch-up).
  do {
    const list = await env.SPORTS_DIGEST_KV.list({ prefix: 'sub:', cursor });
    for (const { name } of list.keys) {
      try {
        let raw = await env.SPORTS_DIGEST_KV.get(name, 'json');
        if (!raw || typeof raw !== 'object' || !Array.isArray(raw.teams) || !raw.teams.length) {
          skipped++;
          continue;
        }

        const legacyTo = normalizeEmail(raw.email || '');
        if (!legacyTo || !isLikelyRealEmail(legacyTo)) {
          skipped++;
          continue;
        }
        raw.email = legacyTo;
        raw = migrateSubscriberSendState(raw);

        // Drop expired/unknown teams in the cheap scan so they never consume a send slot.
        const scanTeams = normalizeTeamIdsOrdered(raw.teams);
        if (!scanTeams.length) {
          skipped++;
          continue;
        }
        raw.teams = scanTeams;

        let sendKey = subscriberSendKey(raw, tick.ymd, tick.hm, tick.weekday, tick.scheduledMs);
        let catchUp = false;
        if (!sendKey) {
          sendKey = subscriberMissedSlotSendKey(raw, tick.ymd, tick.weekday, tick.scheduledMs);
          catchUp = !!sendKey;
        }
        if (!sendKey) {
          noMatch++;
          continue;
        }

        const sinceMs = resolveSubscriberSinceMs(raw, tick.scheduledMs);
        candidates.push({
          name,
          raw,
          sendKey,
          catchUp,
          sinceMs,
          // Exact on-the-hour slots first — catch-ups fill later quarter-hours.
          priority: catchUp ? 1 : 0,
          ageMs: tick.scheduledMs - sinceMs,
          teamCount: Array.isArray(raw.teams) ? raw.teams.length : 0,
        });
      } catch (e) {
        skipped++;
        console.error('Sports digest candidate scan failed', name, e?.message || e);
      }
    }
    cursor = list.list_complete ? undefined : list.cursor;
  } while (cursor);

  candidates.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    if (b.ageMs !== a.ageMs) return b.ageMs - a.ageMs;
    return b.teamCount - a.teamCount;
  });

  let sent = 0;
  let failed = 0;
  let optedOut = 0;
  let doReads = 0;
  let attempted = 0;

  // Phase 2: keep walking the queue until we land MAX successful sends (skips/failures
  // must not burn the only free-plan slot for the tick).
  for (const cand of candidates) {
    if (sent >= SPORTS_DIGEST_MAX_SENDS_PER_TICK) break;
    attempted++;
    const { name, sendKey } = cand;
    let raw = cand.raw;
    try {
      const userIdFromKey = name.startsWith('sub:') ? name.slice(4) : '';
      if (userIdFromKey && env.USER_ACCOUNT) {
        doReads++;
        const profile = await fetchUserAccountDataById(env, userIdFromKey);
        if (!profile) {
          skipped++;
          continue;
        }
        const livePrefs = normalizeSportsDigestPrefs(profile?.emailPreferences?.sportsDigest);
        if (!livePrefs.enabled) {
          optedOut++;
          continue;
        }
        if (!hasConfirmedEmailForProductMail(profile)) {
          skipped++;
          continue;
        }
        const liveEmail = normalizeEmail(profile.email || raw.email || '');
        if (!liveEmail || !isLikelyRealEmail(liveEmail)) {
          skipped++;
          continue;
        }
        raw.email = liveEmail;
        if (profile.username) raw.username = profile.username;
        raw.includeTopHeadlines = livePrefs.includeTopHeadlines === true;
        raw.frequency = livePrefs.frequency;
        raw.customTimes = livePrefs.frequency === 'custom' ? livePrefs.customTimes : [];
        raw.customDays = livePrefs.customDays;
        if (livePrefs.teams.length) raw.teams = livePrefs.teams;
      }

      const sendTeams = normalizeTeamIdsOrdered(raw.teams);
      if (!sendTeams.length) {
        skipped++;
        console.warn('Sports digest skip — no valid teams left', name, raw.teams);
        continue;
      }
      raw.teams = sendTeams;

      const sinceMs = resolveSubscriberSinceMs(raw, tick.scheduledMs);
      const includeTopHeadlines = raw.includeTopHeadlines === true;
      const content = await fetchSportsDigestEmailContent(env, {
        teams: raw.teams,
        username: raw.username || 'there',
        sinceMs,
        includeTopHeadlines,
      });
      await dispatchTransactionalEmail(env, {
        to: raw.email,
        subject: content.subject,
        html: content.html,
        text: content.text,
        fromAddr: 'caleb@ahrenslabs.com',
        fromName: 'Digest',
      });
      const updated = applySendKey(raw, sendKey, tick.scheduledMs);
      await env.SPORTS_DIGEST_KV.put(name, JSON.stringify({ ...updated, email: raw.email, username: raw.username }));
      sent++;
      console.log('Sports digest sent', {
        to: raw.email,
        sendKey,
        teams: raw.teams.length,
        lookbackHours: Math.round((tick.scheduledMs - sinceMs) / 3600000),
        includeTopHeadlines,
        catchUp: cand.catchUp === true,
      });
    } catch (e) {
      failed++;
      console.error('Sports digest send failed', name, e?.message || e);
    }
  }

  const deferred = Math.max(0, candidates.length - attempted);

  console.log('Sports digest cron', {
    sent,
    failed,
    skipped,
    noMatch,
    optedOut,
    doReads,
    due: candidates.length,
    attempted,
    deferred,
    cron: cronExpr,
    central: `${tick.ymd} ${tick.hm}`,
    utcHm: tick.utcHm,
  });
}

function generatePasswordResetToken() {
  return `pwreset_${Date.now()}_${Math.random().toString(36).substr(2, 24)}`;
}

function buildPasswordResetUrl(env, email, token) {
  const base = verificationEmailOrigin(env);
  const path = env.PASSWORD_RESET_LANDING_PATH || '/reset-password.html';
  const pathWithLeadingSlash = path.startsWith('/') ? path : `/${path}`;
  const q = new URLSearchParams({ reset: token, email });
  return `${base}${pathWithLeadingSlash}?${q.toString()}`;
}

async function sendPasswordResetEmail(env, email, username, token) {
  const resetUrl = buildPasswordResetUrl(env, email, token);
  const safeName = String(username).replace(/[<>]/g, '');
  const safeNameHtml = escapeHtmlEmail(safeName);
  const urlEsc = escapeHtmlEmail(resetUrl);
  const subject = 'Secure link — reset your Ahrens Labs password';
  const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head>
<body style="margin:0;padding:0;background:linear-gradient(160deg,#1e1b4b 0%,#0f172a 45%,#9d174d 100%);">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
    <tr><td align="center" style="padding:32px 14px;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" style="max-width:560px;background:#ffffff;border-radius:20px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.4);">
        <tr>
          <td style="padding:28px 32px;background:linear-gradient(115deg,#6366f1 0%,#a855f7 45%,#ec4899 100%);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
            <p style="margin:0;font-size:13px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:#eef2ff;opacity:.95;">Account security</p>
            <p style="margin:10px 0 0 0;font-size:26px;font-weight:900;line-height:1.2;color:#ffffff;">Password reset</p>
            <p style="margin:10px 0 0 0;font-size:15px;line-height:1.55;color:#fce7f3;">Someone (hopefully you) asked for a fresh password. This link is single-use and expires in one hour.</p>
          </td>
        </tr>
        <tr>
          <td style="padding:28px 32px 8px 32px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#0f172a;">
            <p style="margin:0 0 14px 0;font-size:18px;font-weight:700;">Hi ${safeNameHtml},</p>
            <p style="margin:0 0 18px 0;font-size:15px;line-height:1.65;color:#334155;">Tap the button to pick a <strong style="color:#0f172a;">new password</strong>. If the button does not work, use the plain link below — same one-hour window.</p>
            <div style="text-align:center;margin:28px 0;">
              <a href="${resetUrl}" style="display:inline-block;padding:16px 36px;background:linear-gradient(135deg,#6366f1,#db2777);color:#ffffff !important;text-decoration:none;border-radius:999px;font-weight:800;font-size:16px;box-shadow:0 12px 28px rgba(99,102,241,.4);">Reset password</a>
            </div>
            <p style="margin:0 0 8px 0;font-size:13px;color:#64748b;">Plain link:</p>
            <p style="margin:0;padding:12px 14px;background:#f8fafc;border-radius:10px;word-break:break-all;font-size:12px;color:#475569;line-height:1.5;">${urlEsc}</p>
            <p style="margin:22px 0 0 0;font-size:12px;line-height:1.55;color:#94a3b8;">If you did not request this, ignore this message — your password stays unchanged.</p>
          </td>
        </tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
  const text = [
    `Hi ${safeName},`,
    '',
    'We received a request to reset your Ahrens Labs password.',
    `Open this link to choose a new password (expires in one hour): ${resetUrl}`,
    '',
    'If you did not request this, ignore this email.',
  ].join('\n');

  await dispatchTransactionalEmail(env, { to: email, subject, html, text });
}

const FORGOT_PASSWORD_OK_MESSAGE = 'Email sent!';

async function handleForgotPassword(request, env, corsHeaders) {
  let body;
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const normalizedEmail = normalizeEmail(body.email);
  const genericResponse = () =>
    new Response(
      JSON.stringify({ success: true, message: FORGOT_PASSWORD_OK_MESSAGE }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  if (!normalizedEmail || !isLikelyRealEmail(normalizedEmail)) {
    return genericResponse();
  }

  const userId = generateUserId(normalizedEmail);
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);

  const getDataReq = new Request('http://do/getData', { method: 'GET' });
  const getDataRes = await userAccount.fetch(getDataReq);
  const userData = await getDataRes.json();

  if (!userData || typeof userData !== 'object') {
    console.log(
      'Forgot password: no user in legacy email slot (wrong email, or account not on this Worker)',
      { userId }
    );
    return genericResponse();
  }

  const storedEmail = normalizeEmail(userData.email || '');
  if (storedEmail !== normalizedEmail) {
    console.log('Forgot password: stored email does not match request', {
      userId,
      requestEmail: normalizedEmail,
    });
    return genericResponse();
  }

  const token = generatePasswordResetToken();
  const setReq = new Request('http://do/setPasswordResetToken', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
  await userAccount.fetch(setReq);

  const username = userData.username || 'there';
  let emailSendError = null;
  try {
    await sendPasswordResetEmail(env, normalizedEmail, username, token);
  } catch (e) {
    emailSendError = summarizeEmailSendError(e);
    console.error(
      'Forgot password email failed:',
      emailSendError.code,
      emailSendError.message,
      emailSendError.hint || ''
    );
    const clearReq = new Request('http://do/clearPasswordResetToken', { method: 'POST' });
    await userAccount.fetch(clearReq);
  }

  return new Response(
    JSON.stringify({
      success: true,
      message: FORGOT_PASSWORD_OK_MESSAGE,
      emailSendError,
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

async function handleResetPassword(request, env, corsHeaders) {
  let body;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ error: 'Invalid request body' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const { email, token, newPassword } = body;
  const normalizedEmail = normalizeEmail(email);
  if (!normalizedEmail || !token || typeof token !== 'string' || newPassword == null || typeof newPassword !== 'string') {
    return new Response(JSON.stringify({ error: 'Missing email, token, or new password' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }
  if (String(newPassword).length < 6) {
    return new Response(JSON.stringify({ error: 'Password must be at least 6 characters' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userId = generateUserId(normalizedEmail);
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);

  const resetReq = new Request('http://do/resetPasswordWithToken', {
    method: 'POST',
    body: JSON.stringify({ token, newPassword }),
  });
  const resetRes = await userAccount.fetch(resetReq);
  const result = await resetRes.json();

  if (!result.success) {
    return new Response(JSON.stringify({ error: result.error || 'Could not reset password' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  return new Response(
    JSON.stringify({
      success: true,
      message: 'Password updated. You can log in with your new password.',
    }),
    { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
  );
}

function timingSafeEqualStrings(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

/** Same idea as sports-digest send-test: isolate Worker email from signup logic. */
async function handleGraceAhrensSend(request, env) {
  const expected = env.GRACE_EMAIL_SECRET;
  if (!expected || typeof expected !== 'string') {
    return new Response(
      JSON.stringify({
        ok: false,
        reason: 'not_configured',
        message: 'Set GRACE_EMAIL_SECRET on chess-accounts (wrangler secret put GRACE_EMAIL_SECRET).',
      }),
      { status: 503, headers: { 'Content-Type': 'application/json' } }
    );
  }

  const provided = request.headers.get('X-Grace-Email-Secret') || '';
  if (!timingSafeEqualStrings(provided, expected)) {
    return new Response(JSON.stringify({ ok: false, reason: 'unauthorized' }), {
      status: 401,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false, reason: 'invalid_json' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const to = body.to;
  if (!to) {
    return new Response(JSON.stringify({ ok: false, reason: 'missing_to' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const graceFrom = String(env.GRACE_SENDER_EMAIL || 'grace@ahrenslabs.com').trim();
  const defaultReplyTo = String(env.GRACE_REPLY_TO_EMAIL || 'grace@graceahrens.com').trim();
  const fromName =
    body.fromName ||
    (body.from && body.from.name) ||
    env.GRACE_FROM_NAME ||
    'Grace Ahrens';

  const sendOpts = {
    to,
    bcc: body.bcc,
    subject: String(body.subject || ''),
    html: body.html,
    text: body.text,
    fromName,
    replyTo: body.replyTo || defaultReplyTo,
  };

  try {
    const result = await dispatchGraceAhrensEmail(env, sendOpts);
    return new Response(
      JSON.stringify({
        ok: true,
        messageId: result.messageId,
        via: result.provider,
        from: result.fromAddr,
        usedFallbackSender: Boolean(result.usedFallbackSender),
      }),
      { headers: { 'Content-Type': 'application/json' } }
    );
  } catch (err) {
    return new Response(
      JSON.stringify({
        ok: false,
        reason: err?.code || 'send_failed',
        message: err?.message || String(err),
      }),
      { status: 500, headers: { 'Content-Type': 'application/json' } }
    );
  }
}

/** Same idea as sports-digest send-test: isolate Worker email from signup logic. */
async function handleSendTest(request, env, corsHeaders) {
  const expected = env.TEST_SECRET;
  if (!expected || typeof expected !== 'string') {
    return new Response(
      JSON.stringify({
        error: 'Set TEST_SECRET: wrangler secret put TEST_SECRET (then redeploy if needed).',
      }),
      { status: 503, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
  const provided = request.headers.get('X-Test-Secret') || '';
  if (!timingSafeEqualStrings(provided, expected)) {
    return new Response(JSON.stringify({ error: 'Unauthorized' }), {
      status: 401,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  let body = {};
  try {
    body = await request.json();
  } catch {
    body = {};
  }
  const to = normalizeEmail(body.to);
  if (!to) {
    return new Response(
      JSON.stringify({ error: 'Body must be JSON: { "to": "you@example.com" }' }),
      { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  try {
    await dispatchTransactionalEmail(env, {
      to,
      subject: 'chess-accounts email test',
      html: `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"></head><body style="margin:0;padding:0;background:linear-gradient(165deg,#0f766e 0%,#0f172a 100%);"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px;"><table style="max-width:420px;background:#fff;border-radius:14px;padding:24px 26px;box-shadow:0 16px 40px rgba(0,0,0,.25);font-family:system-ui,sans-serif;"><tr><td><p style="margin:0 0 8px 0;font-size:18px;font-weight:800;color:#0f172a;">Outbound OK</p><p style="margin:0;font-size:15px;line-height:1.55;color:#475569;">If you see this, email from the chess-accounts worker is working.</p></td></tr></table></td></tr></table></body></html>`,
      text: 'If you see this, outbound email from chess-accounts works.',
    });
    return new Response(JSON.stringify({ success: true, to }), {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  } catch (err) {
    return new Response(
      JSON.stringify({
        success: false,
        error: err?.message || String(err),
        code: err?.code || undefined,
      }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
}

// Handle email verification — completes signup: marks verified, opens a session, sends welcome on first verify.
async function handleVerifyEmail(request, env, corsHeaders, executionCtx) {
  const url = new URL(request.url);
  const token = url.searchParams.get('token') || url.searchParams.get('verify');
  const emailRaw = url.searchParams.get('email');
  const email = normalizeEmail(emailRaw);

  if (!token || !email) {
    return new Response(JSON.stringify({ error: 'Missing verification token or email' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const userId = generateUserId(email);
  const userAccountId = env.USER_ACCOUNT.idFromName(userId);
  const userAccount = env.USER_ACCOUNT.get(userAccountId);

  const verifyReq = new Request('http://do/verifyEmail', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });

  const verifyRes = await userAccount.fetch(verifyReq);
  const result = await verifyRes.json();

  if (!result.success) {
    return new Response(JSON.stringify({ error: result.error || 'Invalid or expired verification token' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const getDataReq = new Request('http://do/getData', { method: 'GET' });
  const dataRes = await userAccount.fetch(getDataReq);
  const userRow = await dataRes.json();
  if (!userRow || typeof userRow !== 'object') {
    return new Response(JSON.stringify({ error: 'Account not found after verification' }), {
      status: 500,
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    });
  }

  const sessionId = generateSessionId();
  const sessionObjId = env.SESSION.idFromName(sessionId);
  const session = env.SESSION.get(sessionObjId);
  const sessionReq = new Request('http://do/create', {
    method: 'POST',
    body: JSON.stringify({ userId }),
  });
  await session.fetch(sessionReq);

  if (!result.alreadyVerified) {
    const uname = userRow.username || 'there';
    const welcome = () =>
      sendWelcomeGuideEmail(env, email, uname).catch((err) => {
        const w = summarizeEmailSendError(err);
        console.error('Welcome guide email failed:', w.code, w.message, w.hint || '');
      });
    if (executionCtx && typeof executionCtx.waitUntil === 'function') {
      executionCtx.waitUntil(welcome());
    } else {
      await welcome();
    }
  }

  try {
    await syncDailyDigestKvSubscriber(env, userId, userRow);
  } catch (e) {
    console.warn('syncDailyDigestKvSubscriber after verify failed:', e?.message || e);
  }
  try {
    await ensureSportsDigestKvSubscriber(env, userId, userRow);
  } catch (e) {
    console.warn('ensureSportsDigestKvSubscriber after verify failed:', e?.message || e);
  }

  return new Response(
    JSON.stringify({
      success: true,
      message: result.alreadyVerified ? 'Email was already confirmed. You are signed in.' : 'Email verified successfully!',
      sessionId,
      userId,
      username: userRow.username || 'Player',
      email,
      alreadyVerified: !!result.alreadyVerified,
    }),
    {
      headers: { ...corsHeaders, 'Content-Type': 'application/json' },
    }
  );
}

// Password storage: PBKDF2-HMAC-SHA256 with unique random salt per user (not encryption;
// one-way hashing so stored values cannot be recovered). Legacy accounts used bare SHA-256;
// they are upgraded to PBKDF2 on next successful login.
// Cloudflare Workers cap PBKDF2 iterations at 100000 ("above 100000" rejected). Use 99999
// so we stay clearly under any edge-case enforcement; still verify stored 100000 hashes.
const PBKDF2_ITERATIONS = 99999;

function uint8ToHex(u8) {
  return Array.from(u8, (b) => b.toString(16).padStart(2, '0')).join('');
}

function hexToUint8(hex) {
  if (!hex || hex.length % 2 !== 0) return new Uint8Array(0);
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function timingSafeEqualHex(a, b) {
  const aa = String(a).toLowerCase();
  const bb = String(b).toLowerCase();
  if (aa.length !== bb.length) return false;
  let diff = 0;
  for (let i = 0; i < aa.length; i++) {
    diff |= aa.charCodeAt(i) ^ bb.charCodeAt(i);
  }
  return diff === 0;
}

async function pbkdf2Sha256(password, salt, iterations) {
  const enc = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    keyMaterial,
    256
  );
  return new Uint8Array(bits);
}

async function hashPasswordSecure(plain) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await pbkdf2Sha256(plain, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$${PBKDF2_ITERATIONS}$${uint8ToHex(salt)}$${uint8ToHex(hash)}`;
}

async function legacySha256Password(plain) {
  const encoder = new TextEncoder();
  const buf = await crypto.subtle.digest('SHA-256', encoder.encode(plain));
  return uint8ToHex(new Uint8Array(buf));
}

async function verifyStoredPassword(plain, stored) {
  if (plain == null || stored == null || typeof stored !== 'string') return false;
  if (stored.startsWith('pbkdf2$')) {
    const parts = stored.split('$');
    if (parts.length !== 4 || parts[0] !== 'pbkdf2') return false;
    const iter = parseInt(parts[1], 10);
    if (!Number.isFinite(iter) || iter < 10000 || iter > 100000) return false;
    const saltHex = parts[2];
    const expectedHex = parts[3];
    if (!/^[0-9a-fA-F]+$/.test(saltHex) || saltHex.length % 2 !== 0) return false;
    if (!/^[0-9a-fA-F]{64}$/.test(expectedHex)) return false;
    const salt = hexToUint8(saltHex);
    if (salt.length === 0) return false;
    const hash = await pbkdf2Sha256(plain, salt, iter);
    return timingSafeEqualHex(uint8ToHex(hash), expectedHex);
  }
  if (/^[0-9a-fA-F]{64}$/.test(stored)) {
    const legacy = await legacySha256Password(plain);
    return timingSafeEqualHex(legacy, stored);
  }
  return false;
}

/** Matches client `gameHistoryRecordIsFavorite` in js/trifangx_chess_app.js */
function chessGameHistoryRecordIsFavorite(rec) {
  return !!(rec && rec.favorite === true);
}

/** Matches client `trimGameHistoryToCap`: keep all favorites plus up to 50 non-favorites (in list order). */
function trimChessGameHistoryMerged(items) {
  if (!Array.isArray(items)) return [];
  let nonFavKept = 0;
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const r = items[i];
    if (!r) continue;
    if (chessGameHistoryRecordIsFavorite(r)) {
      out.push(r);
    } else if (nonFavKept < 50) {
      out.push(r);
      nonFavKept++;
    }
  }
  return out;
}

/**
 * Union server + client game history by record id so concurrent tabs (multiple live games)
 * cannot overwrite each other's completed games on sync.
 */
function mergeChessGameHistoryForSync(prev, incoming) {
  const prevArr = Array.isArray(prev) ? prev : [];
  const incArr = Array.isArray(incoming) ? incoming : [];
  const byKey = new Map();

  function keyFor(r) {
    if (!r || typeof r !== 'object') return null;
    if (typeof r.id === 'string' && r.id.trim()) return r.id.trim();
    const sa = r.savedAt != null ? String(r.savedAt) : '';
    const h0 =
      Array.isArray(r.historySan) && r.historySan.length ? String(r.historySan[0]) : '';
    if (sa) return `legacy:${sa}:${h0}`;
    return null;
  }

  for (const r of prevArr) {
    const k = keyFor(r);
    if (k) byKey.set(k, r);
  }
  for (const r of incArr) {
    const k = keyFor(r);
    if (k) byKey.set(k, r);
  }

  const arr = Array.from(byKey.values());
  arr.sort((a, b) => {
    const ta = Date.parse(a.savedAt) || 0;
    const tb = Date.parse(b.savedAt) || 0;
    return tb - ta;
  });
  return trimChessGameHistoryMerged(arr);
}

// Durable Object: UserAccount
// Account routes that add, change, or remove a user's own data in an app (admin "last data change").
const USER_APP_WRITE_ROUTES = {
  '/updateClassifyData': 'classify',
  '/updateDeckData': 'deck',
  '/setPlatterState': 'platter',
  '/addPlatterMenuId': 'platter',
  '/removePlatterMenuId': 'platter',
  '/bumpPlatterSyncGeneration': 'platter',
  '/addTetherProjectId': 'tether',
  '/removeTetherProjectId': 'tether',
  '/saveTetherInbox': 'tether',
  '/saveTetherLabelColors': 'tether',
  '/saveTetherSettings': 'tether',
  '/bumpTetherSyncGeneration': 'tether',
};
// Sync-generation bumps go to every member of a shared project or menu; only the one who made the change counts.
const ACTOR_ONLY_ROUTES = new Set(['/bumpPlatterSyncGeneration', '/bumpTetherSyncGeneration']);
const ACTIVITY_KEY = 'activity';
const ACTIVITY_MIN_GAP_MS = 60000;
// Reads made because the person has a page open on ahrenslabs.com or ahrensgames.com carry this header.
const SEEN_HEADER = 'X-Ahrens-Seen';
const SEEN_MIN_GAP_MS = 5 * 60000;

export class UserAccount {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.storage = state.storage;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const app = request.method === 'GET' ? null : USER_APP_WRITE_ROUTES[url.pathname];
    const counts = app && (!ACTOR_ONLY_ROUTES.has(url.pathname) || url.searchParams.get('actor') === '1');
    const seen = request.headers.get(SEEN_HEADER) === '1';
    const response = await this.handleFetch(request);
    if ((counts || seen) && response.ok) await this.noteActivity({ app: counts ? app : null, seen });
    return response;
  }

  // Last time on either site, last sign-in, and last change per app, kept beside the profile (not inside the big
  // userData blob). Written at most every few minutes for visits and once a minute per app.
  async noteActivity({ app = null, login = false, seen = false } = {}) {
    const now = Date.now();
    const activity = (await this.storage.get(ACTIVITY_KEY)) || {};
    const apps = activity.apps && typeof activity.apps === 'object' ? activity.apps : {};
    let changed = false;
    if (app && now - (Number(apps[app]) || 0) >= ACTIVITY_MIN_GAP_MS) {
      apps[app] = now;
      changed = true;
    }
    if ((seen || login) && now - (Number(activity.lastSeenAt) || 0) >= SEEN_MIN_GAP_MS) {
      activity.lastSeenAt = now;
      changed = true;
    }
    if (login) {
      activity.lastLoginAt = now;
      changed = true;
    }
    if (changed) await this.storage.put(ACTIVITY_KEY, { ...activity, apps });
  }

  async handleFetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    
    try {
      const boardSaves = await handleBoardSavesDO(this.storage, request, path);
      if (boardSaves) return boardSaves;
      if (path === '/create' && request.method === 'POST') {
        const { email, password, username } = await request.json();
        const result = await this.create(email, password, username);
        return new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/authenticate' && request.method === 'POST') {
        const { password } = await request.json();
        const result = await this.authenticate(password);
        return new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getData' && request.method === 'GET') {
        const data = await this.getData();
        return new Response(JSON.stringify(data), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/updateData' && request.method === 'POST') {
        const userData = await request.json();
        await this.updateData(userData);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/setVerificationToken' && request.method === 'POST') {
        const { token } = await request.json();
        await this.setVerificationToken(token);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/verifyEmail' && request.method === 'POST') {
        const { token } = await request.json();
        const result = await this.verifyEmail(token);
        return new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/adminForceVerifyEmail' && request.method === 'POST') {
        let body = {};
        try {
          body = await request.json();
        } catch {
          body = {};
        }
        const result = await this.adminForceVerifyEmail(body);
        return new Response(JSON.stringify(result), {
          status: result.success ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        });
      } else if (path === '/adminForceDeleteAccount' && request.method === 'POST') {
        const result = await this.adminForceDeleteAccount();
        return new Response(JSON.stringify(result), {
          status: result.success ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        });
      } else if (path === '/setPasswordResetToken' && request.method === 'POST') {
        const { token } = await request.json();
        await this.setPasswordResetToken(token);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/clearPasswordResetToken' && request.method === 'POST') {
        await this.clearPasswordResetToken();
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/resetPasswordWithToken' && request.method === 'POST') {
        const { token, newPassword } = await request.json();
        const result = await this.resetPasswordWithToken(token, newPassword);
        return new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/changePassword' && request.method === 'POST') {
        const { currentPassword, newPassword } = await request.json();
        const result = await this.changePassword(currentPassword, newPassword);
        return new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/setEmailPreferences' && request.method === 'POST') {
        const body = await request.json();
        const result = await this.setEmailPreferences(body);
        return new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/setHeaderNavItems' && request.method === 'POST') {
        const body = await request.json();
        const result = await this.setHeaderNavItems(body);
        return new Response(JSON.stringify(result), {
          status: result.success ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        });
      } else if (path === '/setSportsDigestPreferences' && request.method === 'POST') {
        const body = await request.json();
        const result = await this.setSportsDigestPreferences(body);
        return new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/setLeaderboardRowColor' && request.method === 'POST') {
        const body = await request.json();
        const result = await this.setLeaderboardRowColor(body);
        return new Response(JSON.stringify(result), {
          status: result.success ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        });
      } else if (path === '/changeUsername' && request.method === 'POST') {
        const { newUsername, password } = await request.json();
        const result = await this.changeUsername(newUsername, password);
        return new Response(JSON.stringify(result), {
          status: result.success ? 200 : result.status || 400,
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/deleteAccount' && request.method === 'POST') {
        const { password } = await request.json();
        const result = await this.deleteAccount(password);
        return new Response(JSON.stringify(result), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/updateChessData' && request.method === 'POST') {
        const chessData = await request.json();
        await this.updateChessData(chessData);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/claimSeasonStep' && request.method === 'POST') {
        const body = await request.json();
        const result = await this.claimSeasonStep(body && typeof body === 'object' ? body : {});
        return new Response(JSON.stringify(result), {
          status: result.success ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        });
      } else if (path === '/resetSeasonTrack' && request.method === 'POST') {
        const result = await this.resetSeasonTrack();
        return new Response(JSON.stringify(result), {
          status: result.success ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        });
      } else if (path === '/setChessLbFlair' && request.method === 'POST') {
        const body = await request.json();
        const result = await this.setChessLbFlair(body && typeof body === 'object' ? body : {});
        return new Response(JSON.stringify(result), {
          status: result.success ? 200 : 400,
          headers: { 'Content-Type': 'application/json' },
        });
      } else if (path === '/getChessData' && request.method === 'GET') {
        const chessData = await this.getChessData();
        return new Response(JSON.stringify(chessData), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getDungeonSlots' && request.method === 'GET') {
        const slotsData = await this.getDungeonSlots();
        return new Response(JSON.stringify(slotsData), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/saveDungeonSlot' && request.method === 'POST') {
        const { slot, data, name } = await request.json();
        await this.saveDungeonSlot(slot, data, name);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/loadDungeonSlot' && request.method === 'POST') {
        const { slot } = await request.json();
        const slotData = await this.loadDungeonSlot(slot);
        return new Response(JSON.stringify(slotData), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/deleteDungeonSlot' && request.method === 'POST') {
        const { slot } = await request.json();
        await this.deleteDungeonSlot(slot);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/updateClassifyData' && request.method === 'POST') {
        const classifyData = await request.json();
        await this.updateClassifyData(classifyData);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getClassifyData' && request.method === 'GET') {
        const classifyData = await this.getClassifyData();
        return new Response(JSON.stringify(classifyData), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getClassifySyncMeta' && request.method === 'GET') {
        const meta = await this.getClassifySyncMeta();
        return new Response(JSON.stringify(meta), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/updateDeckData' && request.method === 'POST') {
        const deckData = await request.json();
        await this.updateDeckData(deckData);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getDeckData' && request.method === 'GET') {
        const deckData = await this.getDeckData();
        return new Response(JSON.stringify(deckData), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getDeckSyncMeta' && request.method === 'GET') {
        const meta = await this.getDeckSyncMeta();
        return new Response(JSON.stringify(meta), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/updateKyrachyngProgress' && request.method === 'POST') {
        const { completed } = await request.json();
        await this.updateKyrachyngProgress(completed);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getKyrachyngProgress' && request.method === 'GET') {
        const progress = await this.getKyrachyngProgress();
        return new Response(JSON.stringify(progress), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getPlatterState' && request.method === 'GET') {
        const state = await this.getPlatterState();
        return new Response(JSON.stringify(state), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getPlatterSyncMeta' && request.method === 'GET') {
        const meta = await this.getPlatterSyncMeta();
        return new Response(JSON.stringify(meta), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/bumpPlatterSyncGeneration' && request.method === 'POST') {
        const meta = await this.bumpPlatterSyncGeneration();
        return new Response(JSON.stringify(meta), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/setPlatterState' && request.method === 'POST') {
        const body = await request.json();
        const state = await this.setPlatterState(body);
        return new Response(JSON.stringify(state), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/addPlatterMenuId' && request.method === 'POST') {
        const { menuId } = await request.json();
        await this.addPlatterMenuId(menuId);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/removePlatterMenuId' && request.method === 'POST') {
        const { menuId } = await request.json();
        await this.removePlatterMenuId(menuId);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getTetherProjectIds' && request.method === 'GET') {
        const projectIds = await this.getTetherProjectIds();
        return new Response(JSON.stringify({ projectIds }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getTetherSyncMeta' && request.method === 'GET') {
        const meta = await this.getTetherSyncMeta();
        return new Response(JSON.stringify(meta), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/bumpTetherSyncGeneration' && request.method === 'POST') {
        const meta = await this.bumpTetherSyncGeneration();
        return new Response(JSON.stringify(meta), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/addTetherProjectId' && request.method === 'POST') {
        const { projectId } = await request.json();
        await this.addTetherProjectId(projectId);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/removeTetherProjectId' && request.method === 'POST') {
        const { projectId } = await request.json();
        await this.removeTetherProjectId(projectId);
        return new Response(JSON.stringify({ success: true }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getTetherInbox' && request.method === 'GET') {
        const tasks = await this.getTetherInbox();
        return new Response(JSON.stringify({ tasks }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/saveTetherInbox' && request.method === 'PUT') {
        const { tasks } = await request.json();
        const saved = await this.saveTetherInbox(tasks);
        return new Response(JSON.stringify({ tasks: saved }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getTetherLabelColors' && request.method === 'GET') {
        const labelColors = await this.getTetherLabelColors();
        return new Response(JSON.stringify({ labelColors }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/saveTetherLabelColors' && request.method === 'PUT') {
        const { labelColors } = await request.json();
        const saved = await this.saveTetherLabelColors(labelColors);
        return new Response(JSON.stringify({ labelColors: saved }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/getTetherSettings' && request.method === 'GET') {
        const settings = await this.getTetherSettings();
        return new Response(JSON.stringify({ settings }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/saveTetherSettings' && request.method === 'PUT') {
        const { settings } = await request.json();
        const saved = await this.saveTetherSettings(settings);
        return new Response(JSON.stringify({ settings: saved }), {
          headers: { 'Content-Type': 'application/json' }
        });
      } else if (path === '/debug' && request.method === 'GET') {
        const allKeys = await this.storage.list();
        const userData = await this.storage.get('userData');
        let userDataSafe = userData;
        if (userData && typeof userData === 'object') {
          userDataSafe = { ...userData };
          if ('passwordHash' in userDataSafe) {
            userDataSafe.passwordHash = userDataSafe.passwordHash ? '[redacted]' : null;
          }
          for (const k of [
            'verificationToken',
            'verificationTokenExpiry',
            'passwordResetToken',
            'passwordResetTokenExpiry',
          ]) {
            if (k in userDataSafe) delete userDataSafe[k];
          }
          // Redact app content bodies (platform-key encryption rollout); keep structure/counts.
          if (userDataSafe.games && typeof userDataSafe.games === 'object') {
            userDataSafe.games = { ...userDataSafe.games };
            if (userDataSafe.games.deck && typeof userDataSafe.games.deck === 'object') {
              const d = userDataSafe.games.deck;
              const decks = Array.isArray(d.decks) ? d.decks : [];
              let cardCount = 0;
              for (const deck of decks) {
                cardCount += Array.isArray(deck?.cards) ? deck.cards.length : 0;
                for (const st of Array.isArray(deck?.stacks) ? deck.stacks : []) {
                  cardCount += Array.isArray(st?.cards) ? st.cards.length : 0;
                }
              }
              userDataSafe.games.deck = {
                _redacted: true,
                deckCount: decks.length,
                cardCount,
                lastUpdated: d.lastUpdated ?? null,
              };
            }
            if (userDataSafe.games.classify && typeof userDataSafe.games.classify === 'object') {
              const c = userDataSafe.games.classify;
              userDataSafe.games.classify = {
                _redacted: true,
                taskCount: Array.isArray(c.tasks) ? c.tasks.length : 0,
              };
            }
            if (userDataSafe.games.dungeon && typeof userDataSafe.games.dungeon === 'object') {
              const slots = userDataSafe.games.dungeon.saveSlots;
              userDataSafe.games.dungeon = {
                _redacted: true,
                slotCount:
                  slots && typeof slots === 'object'
                    ? Object.values(slots).filter(Boolean).length
                    : 0,
              };
            }
          }
          if (userDataSafe.tether && typeof userDataSafe.tether === 'object') {
            const t = userDataSafe.tether;
            userDataSafe.tether = {
              _redacted: true,
              projectCount: Array.isArray(t.projectIds) ? t.projectIds.length : 0,
              inboxTaskCount: Array.isArray(t.inboxTasks) ? t.inboxTasks.length : 0,
              hasSettings: !!t.settings,
              syncGeneration: t.syncGeneration ?? null,
            };
          }
        }
        return new Response(JSON.stringify({
          storageKeys: Array.from(allKeys.keys()),
          userDataValue: userDataSafe,
          userDataType: typeof userData,
          hasUserData: userData !== null,
          hasUserDataUndefined: userData !== undefined,
          checkExistsResult: await this.checkExists()
        }), {
          headers: { 'Content-Type': 'application/json' }
        });
      }
      
      return new Response('UserAccount DO', { status: 200 });
    } catch (error) {
      return new Response(JSON.stringify({ error: error.message }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' }
      });
    }
  }

  async checkExists() {
    const data = await this.storage.get('userData');
    console.log('checkExists - data:', data ? 'EXISTS' : 'NULL', 'DO ID:', this.state.id.toString());
    return data !== null && data !== undefined;
  }

  async create(email, password, username) {
    // Check if already exists — unconfirmed pending signups may be replaced.
    const existing = await this.storage.get('userData');
    console.log('Create user - exists:', !!existing, 'email:', email);
    if (existing) {
      if (existing.emailVerified === false) {
        await this.adminForceDeleteAccount();
      } else {
        return { success: false, error: 'User already exists' };
      }
    }

    const passwordHash = await hashPasswordSecure(password);

    const userData = {
      email,
      username,
      passwordHash,
      createdAt: Date.now(),
      emailVerified: false,
      verificationToken: null,
      emailPreferences: { dailyChallengeEmails: false, digestTimeZone: DEFAULT_DIGEST_TIMEZONE },
      games: {
        chess: {
          achievements: {},
          points: 0,
          shopUnlocks: {
            boards: ['classic'],
            pieces: ['classic'],
            highlightColors: ['red'],
            arrowColors: ['red'],
            legalMoveDots: ['gray-circle'],
            themes: ['light'],
            checkmateEffects: [],
            timeControls: ['none']
          },
          settings: {
            boardStyle: 'classic',
            pieceStyle: 'classic',
            highlightColor: 'red',
            arrowColor: 'red',
            legalMoveDotStyle: 'gray-circle',
            pageTheme: 'light'
          },
          stats: {
            playerStats: { wins: 0, losses: 0, draws: 0 },
            lifetimeStats: {}
          }
        },
        dungeon: {
          saveSlots: {
            slot1: null,
            slot2: null,
            slot3: null
          },
          lastPlayedSlot: null
        },
        classify: {
          tasks: [],
          blockedTimes: [],
          scheduleRules: null,
          vacations: [],
          repeatSkips: {},
          subjectColors: {},
          calendarViewMode: 'month',
          darkMode: null,
          walkthroughCompleted: false,
          hotspotsSeen: [],
          hotspotsEnabled: true,
          lastUpdated: null
        },
        kyrachyng: {
          lessonsCompleted: []
        },
        deck: {
          decks: [],
          lastUpdated: null
        }
      },
      tether: {
        projectIds: [],
        inboxTasks: [],
        labelColors: {},
        settings: {},
      },
      platter: {
        menuIds: [],
        activeMenuId: null,
      }
    };

    await this.storage.put('userData', userData);
    return { success: true };
  }

  async getTetherProjectIds() {
    const userData = await this.storage.get('userData');
    if (!userData) return [];
    if (!userData.tether || !Array.isArray(userData.tether.projectIds)) {
      return [];
    }
    return userData.tether.projectIds.filter((id) => typeof id === 'string' && id.trim());
  }

  async getTetherSyncMeta() {
    const userData = await this.storage.get('userData');
    const tether = userData?.tether;
    return {
      syncGeneration: Number(tether?.syncGeneration) || 0,
    };
  }

  async bumpTetherSyncGeneration() {
    const userData = await this.storage.get('userData');
    if (!userData) return { syncGeneration: 0 };
    if (!userData.tether || typeof userData.tether !== 'object') {
      userData.tether = { projectIds: [], inboxTasks: [], labelColors: {}, settings: {} };
    }
    const next = (Number(userData.tether.syncGeneration) || 0) + 1;
    userData.tether.syncGeneration = next;
    await this.storage.put('userData', userData);
    return { syncGeneration: next };
  }

  async addTetherProjectId(projectId) {
    const pid = projectId != null ? String(projectId).trim() : '';
    if (!pid) return;
    const userData = await this.storage.get('userData');
    if (!userData) return;
    if (!userData.tether || typeof userData.tether !== 'object') {
      userData.tether = { projectIds: [] };
    }
    if (!Array.isArray(userData.tether.projectIds)) {
      userData.tether.projectIds = [];
    }
    if (!userData.tether.projectIds.includes(pid)) {
      userData.tether.projectIds.push(pid);
      await this.storage.put('userData', userData);
    }
  }

  async removeTetherProjectId(projectId) {
    const pid = projectId != null ? String(projectId).trim() : '';
    if (!pid) return;
    const userData = await this.storage.get('userData');
    if (!userData || !userData.tether || !Array.isArray(userData.tether.projectIds)) return;
    userData.tether.projectIds = userData.tether.projectIds.filter((id) => id !== pid);
    await this.storage.put('userData', userData);
  }

  async getTetherInbox() {
    const userData = await this.storage.get('userData');
    if (!userData || !userData.tether || !Array.isArray(userData.tether.inboxTasks)) {
      return [];
    }
    const key = getAppDataKey(this.env);
    return decryptInboxTasks(userData.tether.inboxTasks, key);
  }

  async saveTetherInbox(tasks) {
    const userData = await this.storage.get('userData');
    if (!userData) throw new Error('Account not found');
    if (!userData.tether || typeof userData.tether !== 'object') {
      userData.tether = { projectIds: [], inboxTasks: [], labelColors: {}, settings: {} };
    }
    const key = getAppDataKey(this.env);
    const plain = Array.isArray(tasks) ? tasks : [];
    userData.tether.inboxTasks = await encryptInboxTasks(plain, key);
    await this.storage.put('userData', userData);
    return plain;
  }

  async getTetherLabelColors() {
    const userData = await this.storage.get('userData');
    if (!userData || !userData.tether || typeof userData.tether.labelColors !== 'object') {
      return {};
    }
    return userData.tether.labelColors;
  }

  async saveTetherLabelColors(labelColors) {
    const userData = await this.storage.get('userData');
    if (!userData) throw new Error('Account not found');
    if (!userData.tether || typeof userData.tether !== 'object') {
      userData.tether = { projectIds: [], inboxTasks: [], labelColors: {}, settings: {} };
    }
    userData.tether.labelColors = labelColors && typeof labelColors === 'object' ? labelColors : {};
    await this.storage.put('userData', userData);
    return userData.tether.labelColors;
  }

  async getTetherSettings() {
    const userData = await this.storage.get('userData');
    if (!userData || !userData.tether || typeof userData.tether.settings !== 'object') {
      return {};
    }
    return userData.tether.settings;
  }

  async saveTetherSettings(settings) {
    const userData = await this.storage.get('userData');
    if (!userData) throw new Error('Account not found');
    if (!userData.tether || typeof userData.tether !== 'object') {
      userData.tether = { projectIds: [], inboxTasks: [], labelColors: {}, settings: {} };
    }
    const next = {};
    if (settings && typeof settings === 'object' && typeof settings.myTasksShowAllDays === 'boolean') {
      next.myTasksShowAllDays = settings.myTasksShowAllDays;
    }
    userData.tether.settings = next;
    await this.storage.put('userData', userData);
    return userData.tether.settings;
  }

  async authenticate(password) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false };
    }

    const stored = userData.passwordHash;
    const ok = await verifyStoredPassword(password, stored);
    if (!ok) {
      return { success: false };
    }

    let shouldRehash =
      typeof stored === 'string' && !stored.startsWith('pbkdf2$');
    if (typeof stored === 'string' && stored.startsWith('pbkdf2$')) {
      const parts = stored.split('$');
      if (parts.length !== 4) {
        shouldRehash = true;
      } else {
        const iter = parseInt(parts[1], 10);
        if (!Number.isFinite(iter) || iter !== PBKDF2_ITERATIONS) {
          shouldRehash = true;
        }
      }
    }
    if (shouldRehash) {
      userData.passwordHash = await hashPasswordSecure(password);
      await this.storage.put('userData', userData);
    }
    await this.noteActivity({ login: true });
    return { success: true };
  }

  async getData() {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return null;
    }

    const {
      passwordHash,
      verificationToken,
      verificationTokenExpiry,
      passwordResetToken,
      passwordResetTokenExpiry,
      milestonesEmailNotified,
      ...safeData
    } = userData;
    const epRaw = safeData.emailPreferences;
    const emailPreferences =
      epRaw && typeof epRaw === 'object'
        ? {
            dailyChallengeEmails: false,
            digestTimeZone: DEFAULT_DIGEST_TIMEZONE,
            ...epRaw,
          }
        : { dailyChallengeEmails: false, digestTimeZone: DEFAULT_DIGEST_TIMEZONE };
    if (!emailPreferences.digestTimeZone || !isValidIanaTimeZone(String(emailPreferences.digestTimeZone))) {
      emailPreferences.digestTimeZone = DEFAULT_DIGEST_TIMEZONE;
    }
    emailPreferences.sportsDigest = normalizeSportsDigestPrefs(emailPreferences.sportsDigest);
    const activity = (await this.storage.get(ACTIVITY_KEY)) || null;
    const out = {
      userId: this.state.id.toString(),
      ...safeData,
      emailPreferences,
      ...(activity ? { activity } : {}),
    };
    // Do not expose Deck/Tether content bodies via generic profile reads (ciphertext or plaintext).
    if (out.games && typeof out.games === 'object') {
      out.games = { ...out.games };
      if (out.games.deck && typeof out.games.deck === 'object') {
        const d = out.games.deck;
        const decks = Array.isArray(d.decks) ? d.decks : [];
        let cardCount = 0;
        for (const deck of decks) {
          cardCount += Array.isArray(deck?.cards) ? deck.cards.length : 0;
          for (const st of Array.isArray(deck?.stacks) ? deck.stacks : []) {
            cardCount += Array.isArray(st?.cards) ? st.cards.length : 0;
          }
        }
        out.games.deck = {
          _redacted: true,
          deckCount: decks.length,
          cardCount,
          lastUpdated: d.lastUpdated ?? null,
        };
      }
    }
    if (out.tether && typeof out.tether === 'object') {
      const t = out.tether;
      out.tether = {
        projectIds: Array.isArray(t.projectIds) ? t.projectIds : [],
        inboxTaskCount: Array.isArray(t.inboxTasks) ? t.inboxTasks.length : 0,
        labelColors: t.labelColors && typeof t.labelColors === 'object' ? t.labelColors : {},
        settings: t.settings && typeof t.settings === 'object' ? t.settings : {},
        syncGeneration: t.syncGeneration ?? null,
        _inboxRedacted: true,
      };
    }
    if (Array.isArray(userData.headerNavItems) && userData.headerNavItems.length > 0) {
      const items = sanitizeHeaderNavItems(userData.headerNavItems);
      out.headerNavItems = userData.headerNavV2 ? items : withProjectsDefault(items);
    }
    const chessForLb = out.games?.chess;
    if (userData.leaderboardRowColor == null || userData.leaderboardRowColor === '') {
      out.leaderboardRowColor = null;
    } else {
      out.leaderboardRowColor = sanitizeLeaderboardRowAppearance(userData.leaderboardRowColor, chessForLb) ?? null;
    }
    return out;
  }

  async updateData(newData) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return;
    }

    // Update specific fields
    if (newData.achievements) userData.achievements = newData.achievements;
    if (newData.points !== undefined) userData.points = newData.points;
    if (newData.shopUnlocks) userData.shopUnlocks = newData.shopUnlocks;
    if (newData.settings) userData.settings = newData.settings;
    if (newData.stats) userData.stats = newData.stats;

    await this.storage.put('userData', userData);
  }

  async setVerificationToken(token) {
    const userData = await this.storage.get('userData');
    if (userData) {
      userData.verificationToken = token;
      userData.verificationTokenExpiry = Date.now() + (24 * 60 * 60 * 1000); // 24 hours
      await this.storage.put('userData', userData);
    }
  }

  async verifyEmail(token) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false, error: 'User not found' };
    }

    if (userData.emailVerified) {
      return { success: true, alreadyVerified: true };
    }

    if (userData.verificationToken !== token) {
      return { success: false, error: 'Invalid verification token' };
    }

    if (Date.now() > userData.verificationTokenExpiry) {
      return { success: false, error: 'Verification token expired' };
    }

    // Mark email as verified
    userData.emailVerified = true;
    userData.verificationToken = null;
    userData.verificationTokenExpiry = null;
    await this.storage.put('userData', userData);

    return { success: true, alreadyVerified: false };
  }

  /** Called only from the Worker after admin auth — same end state as successful token verification. */
  async adminForceVerifyEmail(body = {}) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false, error: 'User not found' };
    }
    const backfillEmail =
      body && body.email != null ? normalizeEmail(String(body.email)) : '';
    if (backfillEmail && !normalizeEmail(userData.email || '')) {
      userData.email = backfillEmail;
    }
    if (userData.emailVerified === true) {
      let emailBackfilled = false;
      if (backfillEmail && !normalizeEmail(userData.email || '')) {
        userData.email = backfillEmail;
        await this.storage.put('userData', userData);
        emailBackfilled = true;
      }
      return { success: true, alreadyVerified: true, emailBackfilled };
    }
    userData.emailVerified = true;
    userData.verificationToken = null;
    userData.verificationTokenExpiry = null;
    await this.storage.put('userData', userData);
    return { success: true, alreadyVerified: false, emailBackfilled: !!backfillEmail };
  }

  async setPasswordResetToken(token) {
    const userData = await this.storage.get('userData');
    if (userData) {
      userData.passwordResetToken = token;
      userData.passwordResetTokenExpiry = Date.now() + 60 * 60 * 1000; // 1 hour
      await this.storage.put('userData', userData);
    }
  }

  async clearPasswordResetToken() {
    const userData = await this.storage.get('userData');
    if (userData) {
      userData.passwordResetToken = null;
      userData.passwordResetTokenExpiry = null;
      await this.storage.put('userData', userData);
    }
  }

  async resetPasswordWithToken(token, newPassword) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false, error: 'Invalid or expired reset link' };
    }
    if (!newPassword || String(newPassword).length < 6) {
      return { success: false, error: 'Password must be at least 6 characters' };
    }
    if (!userData.passwordResetToken || userData.passwordResetToken !== token) {
      return { success: false, error: 'Invalid or expired reset link' };
    }
    if (Date.now() > userData.passwordResetTokenExpiry) {
      return { success: false, error: 'Reset link has expired. Request a new one.' };
    }

    userData.passwordHash = await hashPasswordSecure(newPassword);
    userData.passwordResetToken = null;
    userData.passwordResetTokenExpiry = null;
    userData.passwordUpdatedAt = Date.now();
    await this.storage.put('userData', userData);
    return { success: true };
  }

  async setEmailPreferences(body) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false, error: 'User not found' };
    }
    if (!userData.emailPreferences || typeof userData.emailPreferences !== 'object') {
      userData.emailPreferences = { dailyChallengeEmails: false, digestTimeZone: DEFAULT_DIGEST_TIMEZONE };
    } else if (
      !userData.emailPreferences.digestTimeZone ||
      !isValidIanaTimeZone(String(userData.emailPreferences.digestTimeZone))
    ) {
      userData.emailPreferences.digestTimeZone = DEFAULT_DIGEST_TIMEZONE;
    }
    if (body && typeof body.dailyChallengeEmails === 'boolean') {
      userData.emailPreferences.dailyChallengeEmails = body.dailyChallengeEmails;
    }
    userData.emailPreferences.digestTimeZone = DEFAULT_DIGEST_TIMEZONE;
    await this.storage.put('userData', userData);
    return { success: true, emailPreferences: userData.emailPreferences };
  }

  async setSportsDigestPreferences(body) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false, error: 'User not found' };
    }
    if (!userData.emailPreferences || typeof userData.emailPreferences !== 'object') {
      userData.emailPreferences = { dailyChallengeEmails: false, digestTimeZone: DEFAULT_DIGEST_TIMEZONE };
    }
    userData.emailPreferences.sportsDigest = normalizeSportsDigestPrefs(body);
    await this.storage.put('userData', userData);
    return {
      success: true,
      sportsDigest: userData.emailPreferences.sportsDigest,
      emailPreferences: userData.emailPreferences,
    };
  }

  async setLeaderboardRowColor(body) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false, error: 'User not found' };
    }
    const raw = body && Object.prototype.hasOwnProperty.call(body, 'color') ? body.color : undefined;
    if (raw === null || raw === '') {
      delete userData.leaderboardRowColor;
      await this.storage.put('userData', userData);
      return { success: true, leaderboardRowColor: null };
    }
    const chess = userData.games?.chess;
    const normalized = sanitizeLeaderboardRowAppearance(raw, chess);
    if (!normalized) {
      const parsed = parseLeaderboardRowStoredToken(raw);
      if (!parsed) {
        return {
          success: false,
          error:
            'Invalid row style. Choose a standard tint, a season gradient you have unlocked, a shop row color you own, or clear.',
        };
      }
      return {
        success: false,
        error:
          'That row style is locked. Buy row tints in the TrifangX shop, claim season gradients, or pick a standard tint.',
      };
    }
    userData.leaderboardRowColor = normalized;
    await this.storage.put('userData', userData);
    return { success: true, leaderboardRowColor: normalized };
  }

  async setHeaderNavItems(body) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false, error: 'User not found' };
    }
    if (!body || !Array.isArray(body.items)) {
      return { success: false, error: 'Send items (array of nav id strings)' };
    }
    const sanitized = sanitizeHeaderNavItems(body.items);
    userData.headerNavItems = sanitized;
    userData.headerNavV2 = true;
    await this.storage.put('userData', userData);
    return { success: true, headerNavItems: sanitized };
  }

  async changeUsername(newUsernameDisplay, password) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false, error: 'Account not found', status: 404 };
    }
    const ok = await verifyStoredPassword(password || '', userData.passwordHash);
    if (!ok) {
      return { success: false, error: 'Password is incorrect' };
    }

    const trimmed = String(newUsernameDisplay || '').trim();
    if (trimmed.length < 3) {
      return { success: false, error: 'Username must be at least 3 characters' };
    }
    if (trimmed.length > 40) {
      return { success: false, error: 'Username is too long' };
    }

    const newKey = normalizeUsernameForIndex(trimmed);
    const oldKey = normalizeUsernameForIndex(userData.username || '');
    if (!newKey) {
      return { success: false, error: 'Invalid username' };
    }

    const registryUserId = generateUserId(normalizeEmail(userData.email || ''));

    if (newKey !== oldKey) {
      const usernameRegistryId = this.env.USERNAME_REGISTRY.idFromName('global');
      const usernameRegistry = this.env.USERNAME_REGISTRY.get(usernameRegistryId);
      const reserveReq = new Request('http://do/reserve', {
        method: 'POST',
        body: JSON.stringify({ username: newKey, userId: registryUserId }),
      });
      const reserveRes = await usernameRegistry.fetch(reserveReq);
      let reserveData = null;
      try {
        reserveData = await reserveRes.json();
      } catch {
        reserveData = null;
      }
      if (!reserveRes.ok || !reserveData?.success) {
        return {
          success: false,
          error: reserveData?.error || 'Username is already taken',
          status: reserveRes.status === 409 ? 409 : 400,
        };
      }

      userData.username = trimmed;
      await this.storage.put('userData', userData);

      if (oldKey) {
        const releaseReq = new Request('http://do/release', {
          method: 'POST',
          body: JSON.stringify({ username: oldKey, userId: registryUserId }),
        });
        await usernameRegistry.fetch(releaseReq);
      }
    } else {
      userData.username = trimmed;
      await this.storage.put('userData', userData);
    }

    await this.syncChessCareerPointsLeaderboardEntry();
    return { success: true, username: userData.username };
  }

  async changePassword(currentPassword, newPassword) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false, error: 'User not found' };
    }
    if (!newPassword || String(newPassword).length < 6) {
      return { success: false, error: 'Password must be at least 6 characters' };
    }

    const ok = await verifyStoredPassword(currentPassword || '', userData.passwordHash);
    if (!ok) {
      return { success: false, error: 'Current password is incorrect' };
    }

    userData.passwordHash = await hashPasswordSecure(newPassword);
    userData.passwordUpdatedAt = Date.now();
    userData.passwordResetToken = null;
    userData.passwordResetTokenExpiry = null;
    await this.storage.put('userData', userData);
    return { success: true };
  }

  async deleteAccount(password) {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false, error: 'Account not found' };
    }
    const ok = await verifyStoredPassword(password, userData.passwordHash);
    if (!ok) {
      return { success: false, error: 'Password is incorrect' };
    }
    return this.adminForceDeleteAccount();
  }

  async adminForceDeleteAccount() {
    const userData = await this.storage.get('userData');
    if (!userData) {
      return { success: false, error: 'Account not found' };
    }
    const userId = this.state.id.toString();
    if (this.env.CHESS_LEADERBOARD_KV) {
      try {
        await removeChessLeaderboardUser(this.env.CHESS_LEADERBOARD_KV, userId);
      } catch (e) {
        console.error('leaderboard remove on delete failed', e?.message || e);
      }
    }
    await this.storage.delete('userData');
    await deleteBoardSaves(this.storage);
    return { success: true };
  }

  /**
   * Apply server-validated season step claim (see SEASON_CLAIM_NODES, js/chess_seasons.js).
   * Idempotent: if step was already claimed, returns success + alreadyClaimed.
   * Admin preview claims use the same path on `seasonTrack` (challenge skipped only).
   */
  async claimSeasonStep(body) {
    if (body && body.adminPreviewReset) {
      return this.resetAdminPreviewSeasonTrack(body);
    }

    const adminPreviewClaim = !!(body && body.adminPreviewClaim);
    const previewSeasonId = adminPreviewClaim ? String(body?.previewSeasonId || '').trim() : '';
    const stepIndex = Math.max(0, Math.floor(Number(body?.stepIndex)));
    const buyWithPoints = adminPreviewClaim ? false : !!(body && body.buyWithPoints);

    const userData = await this.storage.get('userData');
    if (!userData?.games?.chess) {
      return { success: false, error: 'No chess data' };
    }

    const chess = userData.games.chess;

    ensureSeasonTrackAlignedToUtcMonth(chess);
    let baselineFilled = ensureSeasonTrackEarnBaselineFilled(chess);
    if (baselineFilled) {
      chess.lastUpdated = Date.now();
      userData.games.chess = chess;
      await this.storage.put('userData', userData);
    }

    if (adminPreviewClaim) {
      if (!isValidAdminPreviewSeasonId(previewSeasonId)) {
        return { success: false, error: 'Invalid or closed preview season' };
      }
      ensureAdminPreviewSeasonTrack(chess, previewSeasonId);
    }

    let st =
      chess.seasonTrack && typeof chess.seasonTrack === 'object' ? { ...chess.seasonTrack } : {};
    if (adminPreviewClaim) {
      if (String(st.seasonId || '').trim() !== previewSeasonId) {
        return { success: false, error: 'Could not initialize preview season track' };
      }
    } else if (!/^\d{4}-\d{2}$/.test(String(st.seasonId || '').trim())) {
      st.seasonId = utcChessSeasonIdNow();
      st.nodesCompleted = 0;
    }
    chess.seasonTrack = st;
    const seasonIdForTrack = adminPreviewClaim
      ? previewSeasonId
      : String(st.seasonId || '').trim();
    const utcSid = utcChessSeasonIdNow();
    if (!adminPreviewClaim && seasonIdForTrack !== utcSid) {
      return {
        success: false,
        error:
          'Your cloud save is on season ' +
          seasonIdForTrack +
          ' while the live month is ' +
          utcSid +
          '. Use the preview section below (admin) or open TrifangX to sync before claiming here.',
      };
    }
    const claimNodes = getSeasonClaimNodesForSeasonId(seasonIdForTrack);
    if (!Number.isFinite(stepIndex) || stepIndex < 0 || stepIndex >= claimNodes.length) {
      return { success: false, error: 'Invalid step' };
    }

    const node = claimNodes[stepIndex];
    const done = Math.min(
      CHESS_SEASON_MAX_NODES,
      Math.max(0, Math.floor(Number(st.nodesCompleted) || 0))
    );

    if (done > stepIndex) {
      const outChess = await this.getChessData();
      if (adminPreviewClaim) {
        return {
          success: false,
          error:
            'Preview step ' +
            (stepIndex + 1) +
            ' is already cleared on your save (' +
            done +
            ' preview steps done). Refresh the page — if the timeline looks wrong, use Reset preview track.',
          chess: outChess,
        };
      }
      return { success: true, alreadyClaimed: true, chess: outChess };
    }
    if (done !== stepIndex) {
      return { success: false, error: 'Claim earlier steps first' };
    }

    const earnBaseline = st.earnBaseline && typeof st.earnBaseline === 'object' ? st.earnBaseline : {};

    if (buyWithPoints) {
      const cost = SEASON_STEP_BUYOUT_POINTS[stepIndex];
      if (!Number.isFinite(cost) || cost <= 0) {
        return { success: false, error: 'Buyout unavailable for this step' };
      }
      const spendable = getChessShopSpendable(chess);
      if (spendable < cost) {
        return {
          success: false,
          error: `Not enough shop points (need ${cost.toLocaleString('en-US')}; you have ${spendable.toLocaleString('en-US')} to spend)`,
        };
      }
    } else if (
      !adminPreviewClaim &&
      !seasonChallengeMetSinceBaseline(chess, earnBaseline, node.challengeAchievementId)
    ) {
      return {
        success: false,
        error: 'Finish this challenge in TrifangX after your last claim (or use a step buyout).',
      };
    }

    const prevSnap = chessStatsSnapshot(chess);

    const prevFinaleSnapshot = {
      seasonTrack: { seasonId: seasonIdForTrack, nodesCompleted: done },
      seasonBonusPoints: Math.max(0, Math.floor(Number(chess.seasonBonusPoints) || 0)),
    };

    if (buyWithPoints) {
      const cost = SEASON_STEP_BUYOUT_POINTS[stepIndex];
      const spent = Math.max(0, Math.floor(Number(chess.pointsSpent) || 0));
      chess.pointsSpent = spent + cost;
    }

    applySeasonClaimRewardsToChess(chess, node);
    if (!chess.seasonTrack || typeof chess.seasonTrack !== 'object') chess.seasonTrack = {};
    chess.seasonTrack.nodesCompleted = Math.min(CHESS_SEASON_MAX_NODES, done + 1);
    chess.seasonTrack.seasonId = seasonIdForTrack;
    chess.seasonTrack.earnBaseline = snapshotSeasonEarnBaselineFromChess(chess);
    chess.seasonBonusPoints =
      Math.max(0, Math.floor(Number(chess.seasonBonusPoints) || 0)) +
      Math.max(0, Math.floor(Number(node.bonusPoints) || 0));
    chess.lastUpdated = Date.now();

    await this.storage.put('userData', userData);

    const nextSnap = chessStatsSnapshot(userData.games.chess);
    await persistAndSendChessMilestones(this.env, this.storage, userData, prevSnap, nextSnap);
    await maybeSendSeasonTrackFinaleEmail(this.env, this.storage, userData, prevFinaleSnapshot, userData.games.chess);
    await this.syncChessCareerPointsLeaderboardEntry();

    const outChess = await this.getChessData();
    return { success: true, chess: outChess };
  }

  /** Admin-only: reset preview-season progress on `seasonTrack` and restore stashed live-month track. */
  async resetAdminPreviewSeasonTrack(body) {
    const previewSeasonId = String(body?.previewSeasonId || '').trim();
    if (!isValidAdminPreviewSeasonId(previewSeasonId)) {
      return { success: false, error: 'Invalid or closed preview season' };
    }

    const userData = await this.storage.get('userData');
    if (!userData?.games?.chess) {
      return { success: false, error: 'No chess data' };
    }
    const chess = userData.games.chess;
    let st = chess.seasonTrack && typeof chess.seasonTrack === 'object' ? { ...chess.seasonTrack } : {};
    const stSid = String(st.seasonId || '').trim();
    if (stSid !== previewSeasonId) {
      return { success: false, error: 'No preview progress on your save.' };
    }

    const n = Math.min(CHESS_SEASON_MAX_NODES, Math.max(0, Math.floor(Number(st.nodesCompleted) || 0)));
    if (n <= 0) {
      return { success: false, error: 'No claimed preview steps to reset.' };
    }

    let bonusSubtract = 0;
    const claimNodes = getSeasonClaimNodesForSeasonId(previewSeasonId);
    for (let i = 0; i < n; i++) {
      bonusSubtract += Math.max(0, Math.floor(Number(claimNodes[i]?.bonusPoints) || 0));
    }

    const shopKeys = seasonTrackRewardShopKeysThroughStep(n, previewSeasonId);
    chess.shopUnlocks = removeSeasonShopRewardsFromChessShop(chess.shopUnlocks, shopKeys);

    const tokenSets = collectSeasonLbTokensThroughStep(n, previewSeasonId);
    const prevOwned = st.lbFlairUnlocked && typeof st.lbFlairUnlocked === 'object' ? st.lbFlairUnlocked : {};
    const newOwned = {
      frames: uniqStrings((prevOwned.frames || []).filter((f) => !tokenSets.frames.has(String(f)))),
      titles: uniqStrings((prevOwned.titles || []).filter((t) => !tokenSets.titles.has(String(t)))),
      prefixes: uniqStrings((prevOwned.prefixes || []).filter((p) => !tokenSets.prefixes.has(String(p)))),
      suffixes: uniqStrings((prevOwned.suffixes || []).filter((s) => !tokenSets.suffixes.has(String(s)))),
    };

    const saved = cloneSeasonTrackState(chess.seasonTrackSavedBeforePreview);
    if (saved) {
      chess.seasonTrack = saved;
      delete chess.seasonTrackSavedBeforePreview;
    } else {
      st.lbFlairUnlocked = newOwned;
      st.lbFlair = shrinkLbFlairEquipsToOwned(st.lbFlair, newOwned);
      st.nodesCompleted = 0;
      st.seasonId = utcChessSeasonIdNow();
      st.earnBaseline = snapshotSeasonEarnBaselineFromChess(chess);
      chess.seasonTrack = st;
    }

    const prevSb = Math.max(0, Math.floor(Number(chess.seasonBonusPoints) || 0));
    chess.seasonBonusPoints = Math.max(0, prevSb - bonusSubtract);
    chess.lastUpdated = Date.now();

    if (userData.milestonesEmailNotified && typeof userData.milestonesEmailNotified === 'object') {
      userData.milestonesEmailNotified = { ...userData.milestonesEmailNotified };
      delete userData.milestonesEmailNotified['trifangx_season_finale_' + previewSeasonId];
    }

    sanitizeChessVisualSettingsAfterUnshop(chess);
    await this.storage.put('userData', userData);
    await this.syncChessCareerPointsLeaderboardEntry();

    const outChess = await this.getChessData();
    return {
      success: true,
      chess: outChess,
      resetSteps: n,
      bonusPointsRemoved: bonusSubtract,
    };
  }

  /**
   * Reset the current UTC month’s season ladder: nodes, baseline, this month’s track-only shop unlocks,
   * leaderboard flair unlocked via the track, and the matching slice of `seasonBonusPoints`.
   * Does not remove global TrifangX achievements or refund step buyouts (not stored per step).
   */
  async resetSeasonTrack() {
    const userData = await this.storage.get('userData');
    if (!userData?.games?.chess) {
      return { success: false, error: 'No chess data' };
    }
    const chess = userData.games.chess;
    const utcSid = utcChessSeasonIdNow();
    let st = chess.seasonTrack && typeof chess.seasonTrack === 'object' ? { ...chess.seasonTrack } : {};
    const stSid = String(st.seasonId || '').trim();
    if (!/^\d{4}-\d{2}$/.test(stSid)) {
      return { success: false, error: 'No synced season on file. Open TrifangX while signed in, then try again.' };
    }
    if (stSid !== utcSid) {
      return {
        success: false,
        error:
          'Reset only applies to the active month on your save. Open TrifangX once while signed in if your track looks out of date.',
      };
    }
    const n = Math.min(CHESS_SEASON_MAX_NODES, Math.max(0, Math.floor(Number(st.nodesCompleted) || 0)));
    if (n <= 0) {
      return { success: false, error: `No claimed steps to reset for ${utcSid}.` };
    }

    let bonusSubtract = 0;
    const claimNodes = getSeasonClaimNodesForSeasonId(utcSid);
    for (let i = 0; i < n; i++) {
      bonusSubtract += Math.max(0, Math.floor(Number(claimNodes[i]?.bonusPoints) || 0));
    }

    const shopKeys = seasonTrackRewardShopKeysThroughStep(n, utcSid);
    chess.shopUnlocks = removeSeasonShopRewardsFromChessShop(chess.shopUnlocks, shopKeys);

    const tokenSets = collectSeasonLbTokensThroughStep(n, utcSid);
    const prevOwned = st.lbFlairUnlocked && typeof st.lbFlairUnlocked === 'object' ? st.lbFlairUnlocked : {};
    const newOwned = {
      frames: uniqStrings((prevOwned.frames || []).filter((f) => !tokenSets.frames.has(String(f)))),
      titles: uniqStrings((prevOwned.titles || []).filter((t) => !tokenSets.titles.has(String(t)))),
      prefixes: uniqStrings((prevOwned.prefixes || []).filter((p) => !tokenSets.prefixes.has(String(p)))),
      suffixes: uniqStrings((prevOwned.suffixes || []).filter((s) => !tokenSets.suffixes.has(String(s)))),
    };
    st.lbFlairUnlocked = newOwned;
    st.lbFlair = shrinkLbFlairEquipsToOwned(st.lbFlair, newOwned);
    st.nodesCompleted = 0;
    st.seasonId = utcSid;
    st.earnBaseline = snapshotSeasonEarnBaselineFromChess(chess);
    chess.seasonTrack = st;

    const prevSb = Math.max(0, Math.floor(Number(chess.seasonBonusPoints) || 0));
    chess.seasonBonusPoints = Math.max(0, prevSb - bonusSubtract);
    chess.lastUpdated = Date.now();

    sanitizeChessVisualSettingsAfterUnshop(chess);

    if (!userData.milestonesEmailNotified || typeof userData.milestonesEmailNotified !== 'object') {
      userData.milestonesEmailNotified = {};
    } else {
      userData.milestonesEmailNotified = { ...userData.milestonesEmailNotified };
    }
    delete userData.milestonesEmailNotified['trifangx_season_finale_' + utcSid];

    await this.storage.put('userData', userData);
    await this.syncChessCareerPointsLeaderboardEntry();

    const outChess = await this.getChessData();
    return {
      success: true,
      chess: outChess,
      resetSteps: n,
      bonusPointsRemoved: bonusSubtract,
    };
  }

  /** Equip leaderboard flair; each field must be cleared or chosen from `seasonTrack.lbFlairUnlocked`. */
  async setChessLbFlair(body) {
    const userData = await this.storage.get('userData');
    if (!userData?.games?.chess) {
      return { success: false, error: 'No chess data' };
    }
    const chess = userData.games.chess;
    if (!chess.seasonTrack || typeof chess.seasonTrack !== 'object') {
      chess.seasonTrack = {};
    }
    const st = chess.seasonTrack;
    const prevOwned = st.lbFlairUnlocked && typeof st.lbFlairUnlocked === 'object' ? st.lbFlairUnlocked : {};
    const owned = {
      frames: uniqStrings(prevOwned.frames || []),
      titles: uniqStrings(prevOwned.titles || []),
      prefixes: uniqStrings(prevOwned.prefixes || []),
      suffixes: uniqStrings(prevOwned.suffixes || []),
    };
    const prevEq = sanitizeChessLbFlair(st.lbFlair);
    const incoming = body && typeof body === 'object' ? body : {};

    const next = {
      frame: Object.prototype.hasOwnProperty.call(incoming, 'frame') ? incoming.frame : prevEq.frame,
      title: Object.prototype.hasOwnProperty.call(incoming, 'title') ? incoming.title : prevEq.title,
      prefix: Object.prototype.hasOwnProperty.call(incoming, 'prefix') ? incoming.prefix : prevEq.prefix,
      suffix: Object.prototype.hasOwnProperty.call(incoming, 'suffix') ? incoming.suffix : prevEq.suffix,
    };

    let nextFrame = next.frame;
    if (nextFrame === null || nextFrame === undefined || nextFrame === '') {
      nextFrame = null;
    } else {
      const f = String(nextFrame);
      if (!CHESS_LB_FLAIR_FRAMES.has(f) || !owned.frames.includes(f)) {
        return { success: false, error: 'Frame not unlocked' };
      }
      nextFrame = f;
    }

    let nextTitle = next.title;
    if (nextTitle === null || nextTitle === undefined || (typeof nextTitle === 'string' && !nextTitle.trim())) {
      nextTitle = null;
    } else {
      const t = String(nextTitle)
        .trim()
        .slice(0, 24)
        .replace(/[\u0000-\u001f\u007f]/g, '');
      if (!t) nextTitle = null;
      else if (!owned.titles.includes(t)) {
        return { success: false, error: 'Title not unlocked' };
      } else {
        nextTitle = t;
      }
    }

    const pRaw = next.prefix != null ? String(next.prefix) : '';
    const nextPrefix = [...pRaw].slice(0, 3).join('');
    if (nextPrefix && !owned.prefixes.includes(nextPrefix)) {
      return { success: false, error: 'Prefix not unlocked' };
    }

    const sRaw = next.suffix != null ? String(next.suffix) : '';
    const nextSuffix = [...sRaw].slice(0, 3).join('');
    if (nextSuffix && !owned.suffixes.includes(nextSuffix)) {
      return { success: false, error: 'Suffix not unlocked' };
    }

    st.lbFlair = sanitizeChessLbFlair({
      frame: nextFrame,
      title: nextTitle,
      prefix: nextPrefix,
      suffix: nextSuffix,
    });
    chess.seasonTrack = st;
    chess.lastUpdated = Date.now();
    await this.storage.put('userData', userData);
    await this.syncChessCareerPointsLeaderboardEntry();
    const outChess = await this.getChessData();
    return { success: true, lbFlair: st.lbFlair, chess: outChess };
  }

  async updateChessData(chessData) {
    const userData = await this.storage.get('userData');
    if (!userData) return;
    
    // Update chess game data
    if (!userData.games) userData.games = {};
    if (!userData.games.chess) userData.games.chess = {};

    const replaceHistory =
      chessData.replaceGameHistory === true || chessData.replaceGameHistory === 'true';
    const fullCareerResetSync =
      chessData.fullCareerResetSync === true || chessData.fullCareerResetSync === 'true';
    const restIncoming = { ...chessData };
    delete restIncoming.replaceGameHistory;
    delete restIncoming.fullCareerResetSync;

    const prevChess = userData.games.chess;
    const prevCareerScore = chessLifetimeCareerScore(
      prevChess?.stats?.lifetimeStats,
      prevChess?.stats?.playerStats
    );
    const prevSnap = chessStatsSnapshot(prevChess || {});
    const {
      stats: incomingStats,
      gameHistory: incomingHistoryIgnored,
      seasonTrack: incomingSeasonTrack,
      seasonBonusPoints: incomingSeasonBonus,
      ...restNoStats
    } = restIncoming;

    const hasIncomingSeasonTrack = Object.prototype.hasOwnProperty.call(restIncoming, 'seasonTrack');
    const hasIncomingSeasonBonus = Object.prototype.hasOwnProperty.call(restIncoming, 'seasonBonusPoints');

    const previewSidOpen = adminPreviewJuneSeasonIdIfOpen();
    const prevStSid = String(prevChess?.seasonTrack?.seasonId || '').trim();
    let incomingSeasonTrackForMerge = hasIncomingSeasonTrack ? incomingSeasonTrack : undefined;
    if (
      previewSidOpen &&
      prevStSid === previewSidOpen &&
      incomingSeasonTrackForMerge &&
      String(incomingSeasonTrackForMerge.seasonId || '').trim() !== previewSidOpen
    ) {
      // TrifangX still has the live month locally — do not clobber admin preview progress.
      incomingSeasonTrackForMerge = undefined;
    }

    let mergedHistory;
    if (replaceHistory && Array.isArray(restIncoming.gameHistory)) {
      mergedHistory = trimChessGameHistoryMerged(restIncoming.gameHistory);
    } else if (Array.isArray(restIncoming.gameHistory)) {
      mergedHistory = mergeChessGameHistoryForSync(prevChess.gameHistory, restIncoming.gameHistory);
    } else {
      mergedHistory = mergeChessGameHistoryForSync(prevChess.gameHistory, []);
    }

    if (fullCareerResetSync && prevCareerScore > 40) {
      appendChessCareerBackup(userData.games.chess, snapshotChessCareerStatsBackup(prevChess));
    }

    const mergedStats = mergeChessStatsForSync(prevChess.stats, incomingStats, fullCareerResetSync);
    const mergedSeason = fullCareerResetSync
      ? {
          seasonBonusPoints: 0,
          seasonTrack: {
            seasonId: utcChessSeasonIdNow(),
            nodesCompleted: 0,
            lbFlair: { frame: null, title: null, prefix: '', suffix: '' },
            lbFlairUnlocked: { frames: [], titles: [], prefixes: [], suffixes: [] },
            earnBaseline: {
              games: 0,
              wins: 0,
              castlingMoves: 0,
              promotions: 0,
              capturedRooks: 0,
              checkmateWithQueen: 0,
              knightToF3: 0,
              bishopToF4: 0,
              enPassants: 0,
              capturesByQueen: 0,
              totalCaptures: 0,
              checkmateWithRook: 0,
            },
          },
        }
      : mergeChessSeasonFieldsForSync(
          prevChess,
          incomingSeasonTrackForMerge,
          hasIncomingSeasonBonus ? incomingSeasonBonus : undefined
        );

    const mergedChess = {
      ...prevChess,
      ...restNoStats,
      stats: mergedStats,
      gameHistory: mergedHistory,
      seasonTrack: mergedSeason.seasonTrack,
      seasonBonusPoints: mergedSeason.seasonBonusPoints,
      lastUpdated: Date.now(),
    };
    if (Object.prototype.hasOwnProperty.call(restIncoming, 'shopUnlocks')) {
      mergedChess.shopUnlocks = fullCareerResetSync
        ? mergeShopUnlocksForSync({}, restIncoming.shopUnlocks)
        : mergeShopUnlocksForSync(prevChess.shopUnlocks, restIncoming.shopUnlocks);
    }
    mergedChess.shopUnlocks = ensureChessShopUnlockBasics(mergedChess.shopUnlocks || {});
    if (
      !Object.prototype.hasOwnProperty.call(restIncoming, 'seasonTrackSavedBeforePreview') &&
      prevChess.seasonTrackSavedBeforePreview
    ) {
      mergedChess.seasonTrackSavedBeforePreview = prevChess.seasonTrackSavedBeforePreview;
    }
    delete mergedChess.seasonPreviewTrack;
    delete mergedChess.lbWeekUtc;
    delete mergedChess.lbWeekBaseline;
    delete mergedChess.lbRollBaselineMs;
    delete mergedChess.lbRollBaselineStats;

    const nextCareerScore = chessLifetimeCareerScore(
      mergedChess.stats?.lifetimeStats,
      mergedChess.stats?.playerStats
    );
    if (!fullCareerResetSync && prevCareerScore > 80 && nextCareerScore < prevCareerScore * 0.5) {
      appendChessCareerBackup(mergedChess, snapshotChessCareerStatsBackup(prevChess));
    }

    userData.games.chess = mergedChess;

    if (ensureSeasonTrackAlignedToUtcMonth(userData.games.chess)) {
      userData.games.chess.lastUpdated = Date.now();
    }

    const repairResult = repairChessCareerStatsInPlace(userData.games.chess);
    if (repairResult.repaired) {
      console.log('Repaired chess career stats from', repairResult.source);
    }

    await this.storage.put('userData', userData);

    const nextSnap = chessStatsSnapshot(userData.games.chess);
    await persistAndSendChessMilestones(this.env, this.storage, userData, prevSnap, nextSnap);
    await maybeSendSeasonTrackFinaleEmail(this.env, this.storage, userData, prevChess, mergedChess);
    await this.syncChessCareerPointsLeaderboardEntry();
  }

  /** Pushes career achievement points + username to public leaderboard KV (if bound). */
  async syncChessCareerPointsLeaderboardEntry() {
    const kv = this.env.CHESS_LEADERBOARD_KV;
    if (!kv) return;
    const userData = await this.storage.get('userData');
    if (!userData) return;
    const userId = this.state.id.toString();
    const chess = userData.games?.chess;
    const floorPs = playerStatsWithGameHistoryFloor(chess);
    const games = playerGamesCountFromStats(floorPs);
    const points = leaderboardCareerPointsFromChess(chess, games);
    await upsertChessLeaderboardEntry(kv, userId, userData.username, points);
  }

  async getChessData() {
    const userData = await this.storage.get('userData');
    if (!userData || !userData.games || !userData.games.chess) {
      // Return default chess data
      return {
        achievements: {},
        points: 0,
        shopUnlocks: {
          boards: ['classic'],
          pieces: ['classic'],
          highlightColors: ['red'],
          arrowColors: ['red'],
          legalMoveDots: ['gray-circle'],
          themes: ['light'],
          checkmateEffects: [],
          timeControls: ['none'],
          leaderboardRowColors: [],
        },
        settings: {
          boardStyle: 'classic',
          pieceStyle: 'classic',
          highlightColor: 'red',
          arrowColor: 'red',
          legalMoveDotStyle: 'gray-circle',
          pageTheme: 'light'
        },
        stats: {
          playerStats: { wins: 0, losses: 0, draws: 0 },
          lifetimeStats: {}
        }
      };
    }
    
    const c = userData.games.chess;
    const repairResult = repairChessCareerStatsInPlace(c);
    let previewMigrated = false;
    const seasonAligned = ensureSeasonTrackAlignedToUtcMonth(c);
    const baselineFilled = ensureSeasonTrackEarnBaselineFilled(c);
    let lbRowPersisted = false;
    const stNow = c.seasonTrack && typeof c.seasonTrack === 'object' ? c.seasonTrack : {};
    if (persistSeasonLbRowPresetsFromProgress(c, stNow.seasonId, stNow.nodesCompleted)) {
      lbRowPersisted = true;
    }
    if (backfillSeasonLbRowPresetsFromFinaleMilestones(c, userData)) {
      lbRowPersisted = true;
    }
    if (c.seasonPreviewTrack && typeof c.seasonPreviewTrack === 'object') {
      const psid = String(c.seasonPreviewTrack.seasonId || '').trim();
      const pstDone = Math.max(0, Math.floor(Number(c.seasonPreviewTrack.nodesCompleted) || 0));
      if (isValidAdminPreviewSeasonId(psid) && pstDone > 0) {
        const stSid = String(c.seasonTrack?.seasonId || '').trim();
        if (stSid !== psid) {
          if (/^\d{4}-\d{2}$/.test(stSid) && !c.seasonTrackSavedBeforePreview) {
            const cloned = cloneSeasonTrackState(c.seasonTrack);
            if (cloned) c.seasonTrackSavedBeforePreview = cloned;
          }
          const migrated = cloneSeasonTrackState(c.seasonPreviewTrack);
          if (migrated) c.seasonTrack = migrated;
        }
      }
      delete c.seasonPreviewTrack;
      previewMigrated = true;
    }
    if (repairResult.repaired || previewMigrated || seasonAligned || baselineFilled || lbRowPersisted) {
      userData.games.chess = c;
      await this.storage.put('userData', userData);
      if (repairResult.repaired) {
        console.log('Auto-repaired chess career stats on load from', repairResult.source);
      }
      if (seasonAligned) {
        console.log('Rolled season track forward to', utcChessSeasonIdNow());
      }
    }
    return {
      ...c,
      shopUnlocks: ensureChessShopUnlockBasics(c.shopUnlocks || {}),
    };
  }

  async getDungeonSlots() {
    const userData = await this.storage.get('userData');
    if (!userData || !userData.games || !userData.games.dungeon) {
      return {
        slot1: null,
        slot2: null,
        slot3: null,
        lastPlayedSlot: null
      };
    }
    
    return userData.games.dungeon.saveSlots;
  }

  async saveDungeonSlot(slot, data, name) {
    const userData = await this.storage.get('userData');
    if (!userData) return;
    
    if (!userData.games) userData.games = {};
    if (!userData.games.dungeon) {
      userData.games.dungeon = {
        saveSlots: { slot1: null, slot2: null, slot3: null },
        lastPlayedSlot: null
      };
    }
    
    userData.games.dungeon.saveSlots[slot] = {
      name: name || `Save ${slot.replace('slot', '')}`,
      data: data,
      savedAt: Date.now()
    };
    userData.games.dungeon.lastPlayedSlot = slot;
    
    await this.storage.put('userData', userData);
  }

  async loadDungeonSlot(slot) {
    const userData = await this.storage.get('userData');
    if (!userData || !userData.games || !userData.games.dungeon) {
      return null;
    }
    
    return userData.games.dungeon.saveSlots[slot];
  }

  async deleteDungeonSlot(slot) {
    const userData = await this.storage.get('userData');
    if (!userData || !userData.games || !userData.games.dungeon) return;
    
    userData.games.dungeon.saveSlots[slot] = null;
    await this.storage.put('userData', userData);
  }

  async updateClassifyData(classifyData) {
    const userData = await this.storage.get('userData');
    if (!userData) return;

    if (!userData.games) userData.games = {};
    if (!userData.games.classify) {
      userData.games.classify = {
        tasks: [],
        blockedTimes: [],
        scheduleRules: null,
        vacations: [],
        repeatSkips: {},
        subjectColors: {},
        calendarViewMode: 'month',
        darkMode: null,
        walkthroughCompleted: false,
        hotspotsSeen: [],
        hotspotsEnabled: true
      };
    }

    const existing = userData.games.classify || {};
    const incomingTasks = Array.isArray(classifyData?.tasks) ? classifyData.tasks : null;
    const existingTasks = Array.isArray(existing.tasks) ? existing.tasks : [];
    let nextPayload = { ...classifyData };
    if (incomingTasks) {
      const existingById = new Map(existingTasks.filter(task => task?.id).map(task => [String(task.id), task]));
      const completionRevision = value => {
        const explicit = Number(value?.completionUpdatedAt);
        if (Number.isFinite(explicit) && explicit > 0) return explicit;
        if (value?.completed) {
          const completedAt = Date.parse(String(value.completedDate || ''));
          return Number.isFinite(completedAt) && completedAt > 0 ? completedAt : 1;
        }
        return 0;
      };
      nextPayload.tasks = incomingTasks.map(task => {
        const previous = task?.id ? existingById.get(String(task.id)) : null;
        if (!previous) return task;
        const previousRevision = completionRevision(previous);
        const incomingRevision = completionRevision(task);
        const sameRevisionConflict = previousRevision === incomingRevision && Boolean(previous.completed) !== Boolean(task?.completed);
        if (previousRevision > incomingRevision || sameRevisionConflict) {
          return {
            ...task,
            completed: Boolean(previous.completed),
            completedDate: previous.completedDate || null,
            actualMinutes: previous.actualMinutes ?? null,
            completionUpdatedAt: Number(previous.completionUpdatedAt) || null,
          };
        }
        return task;
      });
    }
    if (
      incomingTasks &&
      incomingTasks.length === 0 &&
      existingTasks.length > 0 &&
      !classifyData?.allowEmptyClassifySync
    ) {
      const { tasks: _droppedTasks, allowEmptyClassifySync: _allowEmpty, ...rest } = nextPayload;
      nextPayload = rest;
    }

    userData.games.classify = {
      ...existing,
      ...nextPayload,
      lastUpdated: Date.now()
    };
    await this.storage.put('userData', userData);
  }

  async getClassifyData() {
    const userData = await this.storage.get('userData');
    if (!userData || !userData.games || !userData.games.classify) {
      return {
        tasks: [],
        blockedTimes: [],
        scheduleRules: null,
        vacations: [],
        repeatSkips: {},
        subjectColors: {},
        calendarViewMode: 'month',
        darkMode: null,
        walkthroughCompleted: false,
        hotspotsSeen: [],
        hotspotsEnabled: true
      };
    }
    return userData.games.classify;
  }

  async getClassifySyncMeta() {
    const userData = await this.storage.get('userData');
    const classify = userData?.games?.classify;
    const tasks = Array.isArray(classify?.tasks) ? classify.tasks : [];
    return {
      lastUpdated: classify?.lastUpdated || 0,
      taskCount: tasks.length,
    };
  }

  async updateDeckData(deckData) {
    const userData = await this.storage.get('userData');
    if (!userData) return;

    if (!userData.games) userData.games = {};
    if (!userData.games.deck) {
      userData.games.deck = {
        decks: [],
        lastUpdated: null,
      };
    }

    const decks = Array.isArray(deckData?.decks) ? deckData.decks : [];
    const key = getAppDataKey(this.env);
    const toStore = await encryptDeckBlob(
      {
        ...userData.games.deck,
        decks,
        lastUpdated: Number(deckData?.lastUpdated) || Date.now(),
        clientLastModified: Number(deckData?.clientLastModified) || 0,
        tombstones: deckData?.tombstones && typeof deckData.tombstones === 'object' ? deckData.tombstones : {},
      },
      key
    );
    userData.games.deck = toStore;
    await this.storage.put('userData', userData);
  }

  async getDeckData() {
    const userData = await this.storage.get('userData');
    if (!userData || !userData.games || !userData.games.deck) {
      return {
        decks: [],
        lastUpdated: null,
      };
    }
    const key = getAppDataKey(this.env);
    return decryptDeckBlob(userData.games.deck, key);
  }

  async getDeckSyncMeta() {
    const userData = await this.storage.get('userData');
    const deck = userData?.games?.deck;
    const decks = Array.isArray(deck?.decks) ? deck.decks : [];
    let cardCount = 0;
    decks.forEach((entry) => {
      cardCount += Array.isArray(entry?.cards) ? entry.cards.length : 0;
      (Array.isArray(entry?.stacks) ? entry.stacks : []).forEach((stack) => {
        cardCount += Array.isArray(stack?.cards) ? stack.cards.length : 0;
      });
    });
    return {
      lastUpdated: deck?.lastUpdated || 0,
      deckCount: decks.length,
      cardCount,
    };
  }

  async updateKyrachyngProgress(completed) {
    const userData = await this.storage.get('userData');
    if (!userData) return;

    if (!userData.games) userData.games = {};
    if (!userData.games.kyrachyng) {
      userData.games.kyrachyng = { lessonsCompleted: [] };
    }

    userData.games.kyrachyng.lessonsCompleted = Array.isArray(completed)
      ? completed.filter(x => typeof x === 'string')
      : [];
    userData.games.kyrachyng.lastUpdated = Date.now();
    await this.storage.put('userData', userData);
  }

  async getKyrachyngProgress() {
    const userData = await this.storage.get('userData');
    if (!userData || !userData.games || !userData.games.kyrachyng) {
      return { lessonsCompleted: [] };
    }
    return {
      lessonsCompleted: Array.isArray(userData.games.kyrachyng.lessonsCompleted)
        ? userData.games.kyrachyng.lessonsCompleted
        : []
    };
  }

  ensurePlatterBucket(userData) {
    if (!userData.platter || typeof userData.platter !== 'object') {
      userData.platter = { menuIds: [], activeMenuId: null };
    }
    if (!Array.isArray(userData.platter.menuIds)) {
      userData.platter.menuIds = [];
    }
    if (userData.platter.activeMenuId != null && typeof userData.platter.activeMenuId !== 'string') {
      userData.platter.activeMenuId = null;
    }
    return userData.platter;
  }

  async getPlatterState() {
    const userData = await this.storage.get('userData');
    if (!userData) return { menuIds: [], activeMenuId: null };
    const platter = this.ensurePlatterBucket(userData);
    return {
      menuIds: platter.menuIds.filter((id) => typeof id === 'string' && id.trim()),
      activeMenuId: typeof platter.activeMenuId === 'string' && platter.activeMenuId.trim()
        ? platter.activeMenuId.trim()
        : null,
    };
  }

  async getPlatterSyncMeta() {
    const userData = await this.storage.get('userData');
    if (!userData) return { syncGeneration: 0, activeMenuId: null };
    const platter = this.ensurePlatterBucket(userData);
    return {
      syncGeneration: Number(platter.syncGeneration) || 0,
      activeMenuId: typeof platter.activeMenuId === 'string' && platter.activeMenuId.trim()
        ? platter.activeMenuId.trim()
        : null,
    };
  }

  async bumpPlatterSyncGeneration() {
    const userData = await this.storage.get('userData');
    if (!userData) return { syncGeneration: 0, activeMenuId: null };
    const platter = this.ensurePlatterBucket(userData);
    const next = (Number(platter.syncGeneration) || 0) + 1;
    platter.syncGeneration = next;
    await this.storage.put('userData', userData);
    return {
      syncGeneration: next,
      activeMenuId: typeof platter.activeMenuId === 'string' && platter.activeMenuId.trim()
        ? platter.activeMenuId.trim()
        : null,
    };
  }

  async setPlatterState(body) {
    const userData = await this.storage.get('userData');
    if (!userData) return { menuIds: [], activeMenuId: null };
    const platter = this.ensurePlatterBucket(userData);
    if (Array.isArray(body?.menuIds)) {
      platter.menuIds = body.menuIds.filter((id) => typeof id === 'string' && id.trim());
    }
    if (body && Object.prototype.hasOwnProperty.call(body, 'activeMenuId')) {
      const active = body.activeMenuId != null ? String(body.activeMenuId).trim() : '';
      platter.activeMenuId = active || null;
    }
    platter.syncGeneration = (Number(platter.syncGeneration) || 0) + 1;
    await this.storage.put('userData', userData);
    return {
      menuIds: platter.menuIds,
      activeMenuId: platter.activeMenuId,
    };
  }

  async addPlatterMenuId(menuId) {
    const mid = menuId != null ? String(menuId).trim() : '';
    if (!mid) return;
    const userData = await this.storage.get('userData');
    if (!userData) return;
    const platter = this.ensurePlatterBucket(userData);
    if (!platter.menuIds.includes(mid)) {
      platter.menuIds.push(mid);
      if (!platter.activeMenuId) platter.activeMenuId = mid;
      await this.storage.put('userData', userData);
    }
  }

  async removePlatterMenuId(menuId) {
    const mid = menuId != null ? String(menuId).trim() : '';
    if (!mid) return;
    const userData = await this.storage.get('userData');
    if (!userData) return;
    const platter = this.ensurePlatterBucket(userData);
    platter.menuIds = platter.menuIds.filter((id) => id !== mid);
    if (platter.activeMenuId === mid) {
      platter.activeMenuId = platter.menuIds[0] || null;
    }
    await this.storage.put('userData', userData);
  }

}

// Durable Object: Session
export class Session {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.storage = state.storage;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    
    if (path === '/create' && request.method === 'POST') {
      const { userId } = await request.json();
      await this.create(userId);
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    } else if (path === '/getUserId' && request.method === 'GET') {
      const userId = await this.getUserId();
      return new Response(JSON.stringify({ userId }), {
        headers: { 'Content-Type': 'application/json' }
      });
    } else if (path === '/destroy' && request.method === 'POST') {
      await this.destroy();
      return new Response(JSON.stringify({ success: true }), {
        headers: { 'Content-Type': 'application/json' }
      });
    }
    
    return new Response('Session DO', { status: 200 });
  }

  async create(userId) {
    await this.storage.put('userId', userId);
    await this.storage.put('createdAt', Date.now());
    // Sessions expire after 30 days
    await this.storage.put('expiresAt', Date.now() + (30 * 24 * 60 * 60 * 1000));
  }

  async getUserId() {
    const expiresAt = await this.storage.get('expiresAt');
    if (!expiresAt || Date.now() > expiresAt) {
      await this.storage.deleteAll();
      return null;
    }
    
    // Extend session on every use (rolling 30-day expiration)
    await this.storage.put('expiresAt', Date.now() + (30 * 24 * 60 * 60 * 1000));
    
    return await this.storage.get('userId');
  }

  async destroy() {
    await this.storage.deleteAll();
  }
}

// Durable Object: UsernameRegistry
export class UsernameRegistry {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.storage = state.storage;
  }

  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (path === '/reserve' && request.method === 'POST') {
      const { username, userId } = await request.json();
      const result = await this.reserve(username, userId);
      return new Response(JSON.stringify(result), {
        status: result.success ? 200 : (result.status || 400),
        headers: { 'Content-Type': 'application/json' }
      });
    } else if (path === '/resolve' && request.method === 'POST') {
      const { username } = await request.json();
      const result = await this.resolve(username);
      return new Response(JSON.stringify(result), {
        status: result.success ? 200 : (result.status || 404),
        headers: { 'Content-Type': 'application/json' }
      });
    } else if (path === '/release' && request.method === 'POST') {
      const { username, userId } = await request.json();
      const result = await this.release(username, userId);
      return new Response(JSON.stringify(result), {
        status: result.success ? 200 : (result.status || 400),
        headers: { 'Content-Type': 'application/json' }
      });
    } else if (path === '/listUserIdsPage' && request.method === 'POST') {
      try {
        let body = {};
        try {
          const raw = await request.text();
          if (raw && String(raw).trim()) body = JSON.parse(raw);
        } catch {
          body = {};
        }
        const limit = Math.min(100, Math.max(1, parseInt(String(body.limit || 35), 10) || 35));
        const startAfter =
          typeof body.startAfter === 'string' && body.startAfter.trim() ? body.startAfter.trim() : undefined;
        const listOpts = { prefix: 'username:', limit };
        if (startAfter) listOpts.startAfter = startAfter;
        const map = await this.storage.list(listOpts);
        const userIds = [];
        let lastKey = null;
        let count = 0;
        for (const [key, val] of map) {
          count++;
          lastKey = key;
          if (val && typeof val === 'object' && val.userId) userIds.push(String(val.userId));
        }
        const nextListCursor = count === limit && lastKey != null ? lastKey : null;
        return new Response(JSON.stringify({ userIds, nextListCursor }), {
          headers: { 'Content-Type': 'application/json' },
        });
      } catch (e) {
        return new Response(JSON.stringify({ error: e?.message || String(e), userIds: [], nextListCursor: null }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' },
        });
      }
    }

    return new Response('UsernameRegistry DO', { status: 200 });
  }

  async reserve(username, userId) {
    const key = normalizeUsernameForIndex(username);
    if (!key || !userId) {
      return { success: false, error: 'Missing username or userId', status: 400 };
    }

    const storageKey = `username:${key}`;
    const existing = await this.storage.get(storageKey);
    if (existing && existing.userId && existing.userId !== userId) {
      return { success: false, error: 'Username is already taken', status: 409 };
    }

    await this.storage.put(storageKey, { userId, username: key, updatedAt: Date.now() });
    return { success: true };
  }

  async resolve(username) {
    const key = normalizeUsernameForIndex(username);
    if (!key) {
      return { success: false, error: 'Missing username', status: 400 };
    }

    const storageKey = `username:${key}`;
    const existing = await this.storage.get(storageKey);
    if (!existing || !existing.userId) {
      return { success: false, error: 'Username not found', status: 404 };
    }
    return { success: true, userId: existing.userId };
  }

  async release(username, userId) {
    const key = normalizeUsernameForIndex(username);
    if (!key) {
      return { success: false, error: 'Missing username', status: 400 };
    }

    const storageKey = `username:${key}`;
    const existing = await this.storage.get(storageKey);
    if (!existing) {
      return { success: true };
    }
    if (userId && existing.userId && existing.userId !== userId) {
      return { success: false, error: 'Username is owned by a different account', status: 409 };
    }

    await this.storage.delete(storageKey);
    return { success: true };
  }
}
