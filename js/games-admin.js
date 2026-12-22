// Shared admin gate for Ahrens Games titles still in private testing.
(function (root) {
  'use strict';
  const ADMIN_EMAIL = 'calebahrens2011@gmail.com';
  const ADMIN_ONLY_PAGES = ['whiteout', 'mythvale', 'varsity'];

  function isAdmin() {
    try {
      return (localStorage.getItem('ahrenslabs_email') || '').trim().toLowerCase() === ADMIN_EMAIL;
    } catch {
      return false;
    }
  }

  function isAdminOnlyPage(page) {
    return ADMIN_ONLY_PAGES.includes(String(page || '').replace(/\.html$/i, ''));
  }

  root.AhrensGamesAdmin = {
    EMAIL: ADMIN_EMAIL,
    PAGES: ADMIN_ONLY_PAGES.slice(),
    isAdmin,
    isAdminOnlyPage,
  };
})(typeof window !== 'undefined' ? window : globalThis);
