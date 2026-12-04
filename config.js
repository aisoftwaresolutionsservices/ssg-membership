/* =====================================================================
 * PER-SCHOOL FRONT-END CONFIG
 * This is the ONLY file you change when you copy the portal for a new
 * school. Everything here is public, so never put a PIN, password or
 * spreadsheet ID in this file.
 * ===================================================================== */
window.APP_CONFIG = {
  // true = Phase 1 demo (sample data inside the browser, no server needed)
  // false = live (uses API_URL below)
  DEMO_MODE: false,

  // Paste the server link (ends with /exec) after deploying the server.
  API_URL: 'https://script.google.com/macros/s/AKfycbx5uNFsxWlzhy2MNUQJ55g1GeoCJvFUgsvjBGOEYoRpFE1LtqizyyObsVg8yrg912DGgg/exec',

  // SSG / APC colours: blue, gold, green
  THEME: {
    primary: '#0D47A1',
    primaryDark: '#0B2F6B',
    accent: '#F2B705',
    background: '#F3F6FB'
  },

  // ID card colours (header band, stripe under it, light background mark)
  CARD_COLORS: {
    main: '#0B2F6B',
    stripe: '#138A36',
    gold: '#F2B705',
    soft: '#EEF3FB',
    title: '#F7D37A',
    footText: '#CFDDF5'
  },

  // Your company branding: shown in the FOOTER only
  COMPANY_NAME: 'AHLIY IMAM SOFTWARE SOLUTIONS (A.I. Software Solutions)',
  COMPANY_LOGO: 'assets/ai-logo-full.png',
  COMPANY_PHONE: '+2348065725007',

  // Request timeout in seconds (slow networks need more)
  TIMEOUT_SECONDS: 90
};
