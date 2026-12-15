(() => {
  const isAdmin = (window.AhrensGamesAdmin && window.AhrensGamesAdmin.isAdmin)
    ? window.AhrensGamesAdmin.isAdmin()
    : (() => {
      try {
        return (localStorage.getItem('ahrenslabs_email') || '').trim().toLowerCase() === 'calebahrens2011@gmail.com';
      } catch {
        return false;
      }
    })();
  document.querySelectorAll('[data-admin-only]').forEach((el) => {
    el.hidden = !isAdmin;
    if (!isAdmin) el.style.display = 'none';
  });
})();
