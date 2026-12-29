<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
    <meta name="theme-color" content="#134632">
    <title>Raseed Khata</title>
    <link rel="stylesheet" href="assets/vendor/fonts/fonts.css">
    <link rel="stylesheet" href="assets/css/app.css?v=6">
</head>
<body>
    <!-- Branded Splash / Loading Overlay -->
    <div id="splash-loader" class="splash-loader">
        <div class="splash-inner">
            <div class="splash-logo-ring">
                <svg viewBox="0 0 64 64" width="44" height="44" fill="none">
                    <rect x="14" y="10" width="36" height="44" rx="5" fill="#FFFFFF"/>
                    <path d="M14 50l4.5-3.5L23 50l4.5-3.5L32 50l4.5-3.5L41 50l4.5-3.5L50 50V54H14v-4z" fill="#134632"/>
                    <rect x="21" y="18" width="22" height="4" rx="2" fill="#134632"/>
                    <rect x="21" y="26" width="16" height="3.5" rx="1.75" fill="#64748B"/>
                    <rect x="21" y="33" width="20" height="3.5" rx="1.75" fill="#64748B"/>
                    <circle cx="44" cy="40" r="9" fill="#F5B82E"/>
                    <path d="M40.5 40l2.5 2.5 4.5-5" stroke="#134632" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
            </div>
            <div class="splash-title">Raseed Khata</div>
            <div class="splash-sub">POS · Wallets · Udhaar · 58mm Print</div>
            <div class="splash-bar"><div class="splash-bar-fill"></div></div>
        </div>
    </div>

    <!-- PIN Lock Screen -->
    <div id="pin-lock-screen" class="pin-lock-screen hidden">
        <div class="pin-box">
            <div class="pin-logo">RK</div>
            <h2 class="pin-title">Raseed Khata</h2>
            <p class="pin-sub">Enter PIN to Unlock</p>
            <div id="pin-dots" class="pin-dots">
                <span class="pin-dot"></span>
                <span class="pin-dot"></span>
                <span class="pin-dot"></span>
                <span class="pin-dot"></span>
            </div>
            <div id="pin-error-msg" class="pin-error-msg"></div>
            <div id="pin-default-hint" class="pin-default-hint hidden">Default PIN: <strong>1234</strong> (Change in More → Security PIN)</div>
            <div class="pin-keypad">
                <button type="button" class="pin-key" data-digit="1">1</button>
                <button type="button" class="pin-key" data-digit="2">2</button>
                <button type="button" class="pin-key" data-digit="3">3</button>
                <button type="button" class="pin-key" data-digit="4">4</button>
                <button type="button" class="pin-key" data-digit="5">5</button>
                <button type="button" class="pin-key" data-digit="6">6</button>
                <button type="button" class="pin-key" data-digit="7">7</button>
                <button type="button" class="pin-key" data-digit="8">8</button>
                <button type="button" class="pin-key" data-digit="9">9</button>
                <button type="button" class="pin-key pin-key-fn" data-fn="clear">CLR</button>
                <button type="button" class="pin-key" data-digit="0">0</button>
                <button type="button" class="pin-key pin-key-fn" data-fn="back">⌫</button>
            </div>
            <button type="button" id="pin-unlock-btn" class="btn btn-gold pin-unlock-btn">Unlock</button>
            <button type="button" id="pin-bio-btn" class="btn btn-outline hidden" style="margin-top:10px;width:100%;color:#fff;border-color:rgba(255,255,255,0.35);">
                &#128275; Fingerprint Unlock
            </button>
        </div>
    </div>

    <div class="app-shell">
        <!-- Top App Bar -->
        <header id="top-bar" class="top-bar">
            <button id="top-back-btn" class="top-back-btn hidden" aria-label="Back">
                <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M19 12H5M12 19l-7-7 7-7"/>
                </svg>
            </button>
            <div id="top-home-badge" class="top-home-badge">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                    <path d="M4 2v20l3-2 3 2 3-2 3 2 4-2V2l-4 2-3-2-3 2-3-2-4 2z"/>
                    <path d="M8 8h8M8 12h8M8 16h5"/>
                </svg>
            </div>
            <h1 id="top-title" class="top-title">RMG Communication</h1>
            <button id="top-action-btn" class="top-action-btn hidden" aria-label="Action"></button>
        </header>

        <div id="top-progress-bar" class="hidden"><div class="tpb-fill"></div></div>
        <div id="ptr-indicator" aria-hidden="true">
            <span class="ptr-spinner">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14"/><path d="M19 12l-7 7-7-7"/></svg>
            </span>
            <span id="ptr-text">Pull to refresh</span>
        </div>

        <!-- Main Dynamic Content -->
        <main id="app-view" class="app-view"></main>

        <!-- Bottom Navigation -->
        <nav id="bottom-nav" class="bottom-nav">
            <button class="nav-item active" data-tab="home">
                <span class="nav-icon">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                        <path d="M12 3L3 10.5V20a1 1 0 001 1h5v-6h6v6h5a1 1 0 001-1v-9.5L12 3z"/>
                    </svg>
                </span>
                <span class="nav-label">Home</span>
            </button>
            <button class="nav-item" data-tab="register">
                <span class="nav-icon">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                        <path d="M5 3v18l2.5-1.5L10 21l2.5-1.5L15 21l2.5-1.5L20 21V3H5z"/>
                        <path d="M9 8h7M9 12h7M9 16h4"/>
                    </svg>
                </span>
                <span class="nav-label">Register</span>
            </button>
            <button class="nav-item nav-center" data-tab="wallets">
                <span class="nav-wallet-pill">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
                        <path d="M3 6a3 3 0 013-3h12a2 2 0 012 2v2h1a1 1 0 011 1v8a2 2 0 01-2 2H6a3 3 0 01-3-3V6zm15 4a1.5 1.5 0 100 3h2v-3h-2z"/>
                    </svg>
                </span>
                <span class="nav-label">Wallets</span>
            </button>
            <button class="nav-item" data-tab="reports">
                <span class="nav-icon">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                        <path d="M5 20V14M10 20V8M15 20V11M20 20V5"/>
                    </svg>
                </span>
                <span class="nav-label">Reports</span>
            </button>
            <button class="nav-item" data-tab="more">
                <span class="nav-icon">
                    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
                        <path d="M4 7h16M4 12h16M4 17h16"/>
                    </svg>
                </span>
                <span class="nav-label">More</span>
            </button>
        </nav>
    </div>

    <!-- Modal Overlay -->
    <div id="modal-overlay" class="modal-overlay hidden">
        <div id="modal-sheet" class="modal-sheet"></div>
    </div>

    <!-- Toast -->
    <div id="toast" class="toast hidden"></div>

    <!-- Hidden 58mm Thermal Print Area -->
    <div id="print-area" class="print-area"></div>

    <!-- Hidden File Inputs (sr-file-input so Android WebView always triggers onShowFileChooser) -->
    <input type="file" id="hidden-receipt-img-input" accept="image/*" class="sr-file-input">
    <input type="file" id="hidden-picture-input" accept="image/*" class="sr-file-input">
    <input type="file" id="hidden-pdf-input" accept="application/pdf,.pdf" class="sr-file-input">

    <script src="assets/js/escpos.js?v=6"></script>
    <script src="assets/js/app.js?v=6"></script>
</body>
</html>
