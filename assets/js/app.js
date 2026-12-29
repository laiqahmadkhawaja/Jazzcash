/**
 * Raseed Khata — Main Single-Page App Controller
 */
(function () {
    const state = {
        tab: 'home',
        subview: null, // 'quick_bill' | 'udhaar' | 'customer_ledger' | 'close_day' | 'type_receipt'
        settings: {},
        stats: { earned_today: 0, moved_today: 0, receipts_today: 0, total_udhaar: 0 },
        wallets: [],
        categories: [],
        preset_items: [],
        customers: [],
        recent: [],
        cart: [],
        paidNowEdited: false,
        selectedWalletId: 1,
        selectedCustomerId: null,
        productSearch: '',
        selectedCategory: 'All',
        registerFilter: 'all',
        registerSearch: '',
        reportRange: 'today',
        activeCustomer: null,
        activeCustomerEntries: [],
        activeWallet: null,
        activeWalletEntries: [],
        pinUnlocked: false,
        pendingRequests: 0,
        navDir: 'enter',
    };

    const TAB_ORDER = { home: 0, register: 1, wallets: 2, reports: 3, more: 4 };

    const $view = document.getElementById('app-view');
    const $topTitle = document.getElementById('top-title');
    const $topBack = document.getElementById('top-back-btn');
    const $topBadge = document.getElementById('top-home-badge');
    const $topAction = document.getElementById('top-action-btn');
    const $bottomNav = document.getElementById('bottom-nav');
    const $modalOverlay = document.getElementById('modal-overlay');
    const $modalSheet = document.getElementById('modal-sheet');
    const $printArea = document.getElementById('print-area');

    function esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    function rs(num) {
        return 'Rs ' + Math.round(Number(num) || 0).toLocaleString('en-US');
    }

    function toast(msg) {
        const el = document.getElementById('toast');
        el.textContent = msg;
        el.classList.remove('hidden');
        clearTimeout(toast._t);
        toast._t = setTimeout(() => el.classList.add('hidden'), 2600);
    }

    function setLoading(isLoading) {
        state.pendingRequests = Math.max(0, state.pendingRequests + (isLoading ? 1 : -1));
        const bar = document.getElementById('top-progress-bar');
        if (bar) bar.classList.toggle('hidden', state.pendingRequests === 0);
    }

    function skeletonListHtml(count = 3) {
        return Array.from({ length: count }, () => `
            <div class="skeleton-card">
                <div class="skeleton-line w-60"></div>
                <div class="skeleton-line w-40"></div>
            </div>
        `).join('');
    }

    async function api(action, opts = {}) {
        const method = opts.method || 'GET';
        const url = `api.php?action=${encodeURIComponent(action)}` + (opts.query ? '&' + opts.query : '');
        const fetchOpts = { method, headers: {} };
        if (opts.body !== undefined) {
            fetchOpts.headers['Content-Type'] = 'application/json';
            fetchOpts.body = JSON.stringify(opts.body);
        }
        setLoading(true);
        let data;
        try {
            const res = await fetch(url, fetchOpts);
            data = await res.json();
            if (!data.ok) {
                throw new Error(data.error || 'Request failed');
            }
        } finally {
            setLoading(false);
        }
        if (data.settings) state.settings = data.settings;
        if (data.stats) state.stats = data.stats;
        if (data.wallets) state.wallets = data.wallets;
        if (data.categories) state.categories = data.categories;
        if (data.preset_items) state.preset_items = data.preset_items;
        if (data.customers) state.customers = data.customers;
        if (data.recent) state.recent = data.recent;
        if (method === 'POST' && action !== 'verify_pin' && window.RaseedAndroid && typeof window.RaseedAndroid.syncAutoBackup === 'function') {
            clearTimeout(api._syncTimer);
            api._syncTimer = setTimeout(() => window.RaseedAndroid.syncAutoBackup(), 1200);
        }
        return data;
    }

    function openModal(title, html) {
        $modalSheet.innerHTML = `
            <div class="modal-head">
                <h3 class="modal-title">${esc(title)}</h3>
                <button class="modal-close" id="modal-close-btn">&times;</button>
            </div>
            <div>${html}</div>
        `;
        $modalOverlay.classList.remove('hidden');
        document.getElementById('modal-close-btn').onclick = closeModal;
    }

    function closeModal() {
        if ($modalOverlay.classList.contains('hidden') || $modalOverlay.classList.contains('closing')) return;
        $modalOverlay.classList.add('closing');
        setTimeout(() => {
            $modalOverlay.classList.remove('closing');
            $modalOverlay.classList.add('hidden');
            $modalSheet.innerHTML = '';
        }, 175);
    }

    $modalOverlay.addEventListener('click', (e) => {
        if (e.target === $modalOverlay) closeModal();
    });

    const routeHistory = [{ tab: 'home', subview: null }];

    // Navigation
    function setRoute(tab, subview = null, pushHistory = true) {
        const prevTab = state.tab;
        const prevSub = state.subview;
        if (!pushHistory) {
            state.navDir = 'prev';
        } else if (subview && !prevSub) {
            state.navDir = 'next';
        } else if (!subview && prevSub) {
            state.navDir = 'prev';
        } else if ((TAB_ORDER[tab] ?? 0) > (TAB_ORDER[prevTab] ?? 0)) {
            state.navDir = 'next';
        } else if ((TAB_ORDER[tab] ?? 0) < (TAB_ORDER[prevTab] ?? 0)) {
            state.navDir = 'prev';
        } else {
            state.navDir = 'enter';
        }
        state.tab = tab;
        state.subview = subview;
        if (pushHistory) {
            const top = routeHistory[routeHistory.length - 1];
            if (!top || top.tab !== tab || top.subview !== subview) {
                routeHistory.push({ tab, subview });
                if (routeHistory.length > 30) routeHistory.shift();
            }
        }
        document.querySelectorAll('.nav-item').forEach(btn => {
            btn.classList.toggle('active', btn.dataset.tab === tab && !subview);
        });
        render();
    }

    window.handleAndroidBackPress = function () {
        const pinScreen = document.getElementById('pin-lock-screen');
        if (pinScreen && !pinScreen.classList.contains('hidden')) {
            return false;
        }
        if ($modalOverlay && !$modalOverlay.classList.contains('hidden')) {
            closeModal();
            return true;
        }
        if (routeHistory.length > 1) {
            routeHistory.pop();
            const prev = routeHistory[routeHistory.length - 1];
            setRoute(prev.tab, prev.subview, false);
            return true;
        }
        if (state.subview) {
            setRoute(state.tab, null, false);
            return true;
        }
        if (state.tab !== 'home') {
            setRoute('home', null, false);
            return true;
        }
        return false;
    };

    $topBack.addEventListener('click', () => {
        if (!window.handleAndroidBackPress()) {
            setRoute(state.tab, null);
        }
    });

    $bottomNav.addEventListener('click', (e) => {
        const btn = e.target.closest('.nav-item');
        if (!btn) return;
        setRoute(btn.dataset.tab, null);
    });

    function updateTopBar() {
        const titles = {
            quick_bill: 'Quick bill',
            udhaar: 'Udhaar khata',
            customer_ledger: state.activeCustomer ? state.activeCustomer.name : 'Customer Ledger',
            close_day: 'Close the day',
            type_receipt: 'Type bank receipt',
            products: 'Products & Categories',
            wallet_ledger: state.activeWallet ? state.activeWallet.name : 'Account Ledger',
        };
        if (state.subview) {
            $topBack.classList.remove('hidden');
            $topBadge.classList.add('hidden');
            $topTitle.textContent = titles[state.subview] || 'Raseed Khata';
            $bottomNav.classList.add('hidden');
        } else {
            $topBack.classList.add('hidden');
            $topBadge.classList.remove('hidden');
            const tabTitles = {
                home: state.settings.shop_name || 'Raseed Khata',
                register: 'Register',
                wallets: 'Wallets',
                reports: 'Reports',
                more: 'More & Settings',
            };
            $topTitle.textContent = tabTitles[state.tab] || 'Raseed Khata';
            $bottomNav.classList.remove('hidden');
        }
        $topAction.classList.add('hidden');
    }

    function render() {
        updateTopBar();
        $view.classList.remove('view-enter', 'view-slide-next', 'view-slide-prev');
        void $view.offsetWidth;
        const animCls = state.navDir === 'next' ? 'view-slide-next' : (state.navDir === 'prev' ? 'view-slide-prev' : 'view-enter');
        $view.classList.add(animCls);
        state.navDir = 'enter';
        if (state.subview === 'quick_bill') return renderQuickBill();
        if (state.subview === 'udhaar') return renderUdhaar();
        if (state.subview === 'customer_ledger') return renderCustomerLedger();
        if (state.subview === 'close_day') return renderCloseDay();
        if (state.subview === 'type_receipt') return renderTypeReceipt();
        if (state.subview === 'products') return renderProductsManager();
        if (state.subview === 'wallet_ledger') return renderWalletLedger();

        if (state.tab === 'home') return renderHome();
        if (state.tab === 'register') return renderRegister();
        if (state.tab === 'wallets') return renderWallets();
        if (state.tab === 'reports') return renderReports();
        if (state.tab === 'more') return renderMore();
    }

    // ==================== HOME VIEW ====================
    function renderHome() {
        const walletCards = state.wallets.map(w => `
            <div class="wallet-chip" data-wallet-id="${w.id}">
                <div class="wallet-chip-top">
                    <span class="wallet-dot" style="background:${esc(w.color_hex)}"></span>
                    <span>${esc(w.name)}</span>
                </div>
                <div class="wallet-chip-bal">${rs(w.balance)}</div>
            </div>
        `).join('');

        const recentHtml = state.recent.length ? state.recent.map(r => `
            <div class="list-card" data-kind="${esc(r.kind)}" data-id="${r.id}">
                <div class="list-left">
                    <div class="avatar-circle">${esc((r.title || 'R')[0].toUpperCase())}</div>
                    <div style="min-width:0">
                        <div class="list-title">${esc(r.title)}</div>
                        <div class="list-sub">${esc(r.subtitle)} · ${esc((r.created_at || '').slice(11, 16))}</div>
                    </div>
                </div>
                <div class="list-amt ${r.kind === 'udhaar' ? 'amt-red' : 'amt-green'}">${rs(r.amount)}</div>
            </div>
        `).join('') : `<div class="card-box" style="text-align:center;color:var(--text-muted)">No transactions yet today.</div>`;

        $view.innerHTML = `
            <section class="hero-card">
                <div class="hero-label">Earned today</div>
                <div class="hero-amount">${rs(state.stats.earned_today)}</div>
                <div class="hero-sub-grid">
                    <div class="hero-sub-box">
                        <div class="hero-sub-label">Moved today</div>
                        <div class="hero-sub-val">${rs(state.stats.moved_today)}</div>
                    </div>
                    <div class="hero-sub-box" id="hero-receipts-box" style="cursor:pointer">
                        <div class="hero-sub-label">Receipts</div>
                        <div class="hero-sub-val">${state.stats.receipts_today}</div>
                    </div>
                </div>
            </section>

            <section class="wallet-strip">${walletCards}</section>

            <section class="action-grid-3">
                <div class="action-tile" id="go-quick-bill">
                    <div class="action-icon-box" style="background:var(--green-primary)">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                            <path d="M7 18c-1.1 0-1.99.9-1.99 2S5.9 22 7 22s2-.9 2-2-.9-2-2-2zm10 0c-1.1 0-1.99.9-1.99 2S15.9 22 17 22s2-.9 2-2-.9-2-2-2zM7.16 14.26l.03-.12.9-1.64h7.45c.75 0 1.41-.41 1.75-1.03l3.58-6.49A1 1 0 0019.99 4H5.21l-.94-2H1v2h2l3.6 7.59-1.35 2.44C4.52 15.37 5.48 17 7 17h12v-2H7.42c-.14 0-.25-.11-.26-.24z"/>
                        </svg>
                    </div>
                    <span class="action-tile-label">Quick bill</span>
                </div>
                <div class="action-tile" id="go-udhaar">
                    <div class="action-icon-box" style="background:var(--maroon)">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor">
                            <path d="M18 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V4a2 2 0 00-2-2zM9 4h2v5l-1-.75L9 9V4z"/>
                        </svg>
                    </div>
                    <span class="action-tile-label">Udhaar khata</span>
                </div>
                <div class="action-tile" id="go-close-day">
                    <div class="action-icon-box" style="background:#1E6F5C">
                        <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="3" y="6" width="18" height="12" rx="2"/>
                            <circle cx="12" cy="12" r="3"/>
                        </svg>
                    </div>
                    <span class="action-tile-label">Close the day</span>
                </div>
            </section>

            <section class="bank-print-card">
                <div class="bank-print-head">
                    <div class="share-badge">
                        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
                            <circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/>
                            <path d="M8.59 13.51l6.83 3.98M15.41 6.51l-6.82 3.98"/>
                        </svg>
                    </div>
                    <div class="bank-print-title">Print any bank receipt</div>
                </div>
                <div class="bank-print-steps">
                    1. Send the money from any bank or wallet app<br>
                    2. On its receipt, tap Share<br>
                    3. Choose Raseed Khata – print
                </div>
                <div class="bank-btn-grid">
                    <button class="btn btn-primary" id="btn-pick-receipt">
                        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2">
                            <rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/>
                            <path d="M21 15l-5-5L5 21"/>
                        </svg>
                        Pick a receipt picture
                    </button>
                    <button class="btn btn-soft" id="btn-type-receipt">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M12 20h9M16.5 3.5a2.12 2.12 0 013 3L7 19l-4 1 1-4L16.5 3.5z"/>
                        </svg>
                        Type it in
                    </button>
                </div>
                <div class="bank-btn-grid-2">
                    <button class="btn btn-outline" id="btn-print-pic">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/>
                            <rect x="6" y="14" width="12" height="8"/>
                        </svg>
                        Print a picture
                    </button>
                    <button class="btn btn-outline" id="btn-print-pdf">
                        <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M14 2H6a2 2 0 00-2 2v16a2 2 0 002 2h12a2 2 0 002-2V8z"/>
                            <path d="M14 2v6h6M9 15h6"/>
                        </svg>
                        Print a PDF
                    </button>
                </div>
            </section>

            <div class="section-head">
                <span class="section-title">Recent</span>
                <button class="section-link" id="btn-see-all">See all</button>
            </div>
            <div class="list-stack">${recentHtml}</div>
        `;

        document.getElementById('go-quick-bill').onclick = () => {
            state.paidNowEdited = false;
            setRoute('home', 'quick_bill');
        };
        document.getElementById('go-udhaar').onclick = () => setRoute('home', 'udhaar');
        document.getElementById('go-close-day').onclick = () => setRoute('home', 'close_day');
        document.getElementById('btn-type-receipt').onclick = () => setRoute('home', 'type_receipt');
        document.getElementById('btn-see-all').onclick = () => setRoute('register', null);

        document.querySelectorAll('.wallet-chip').forEach(el => {
            el.onclick = () => setRoute('wallets', null);
        });

        document.getElementById('btn-pick-receipt').onclick = () => {
            document.getElementById('hidden-receipt-img-input').click();
        };
        document.getElementById('btn-print-pic').onclick = () => {
            document.getElementById('hidden-picture-input').click();
        };
        document.getElementById('btn-print-pdf').onclick = () => {
            document.getElementById('hidden-pdf-input').click();
        };

        document.getElementById('hero-receipts-box').onclick = () => {
            state.registerFilter = 'all';
            setRoute('register', null);
        };

        $view.querySelectorAll('.list-card[data-kind]').forEach(card => {
            card.onclick = () => openVoucher(card.dataset.kind, card.dataset.id);
        });
    }

    // ==================== QUICK BILL (POS) ====================
    function getCartTotal() {
        return state.cart.reduce((sum, it) => sum + (Number(it.price) || 0), 0);
    }

    function addToCart(name, unitPrice) {
        const existing = state.cart.find(c => c.name.toLowerCase() === name.toLowerCase() && c.unitPrice === Number(unitPrice));
        if (existing) {
            existing.qty += 1;
            existing.price = existing.qty * existing.unitPrice;
        } else {
            state.cart.push({ name, qty: 1, unitPrice: Number(unitPrice), price: Number(unitPrice) });
        }
        renderQuickBill();
    }

    function renderQuickBill() {
        const total = getCartTotal();
        const paidInputEl = document.getElementById('qb-paid-now');
        let paidVal = total;
        if (state.paidNowEdited && paidInputEl) {
            paidVal = Math.min(total, Math.max(0, Number(paidInputEl.value) || 0));
        }

        const q = (state.productSearch || '').trim().toLowerCase();
        const cat = state.selectedCategory || 'All';
        const filteredPresets = state.preset_items.filter(p => {
            const pCat = p.category || 'General';
            if (cat !== 'All' && pCat !== cat) return false;
            if (q && !p.name.toLowerCase().includes(q) && !pCat.toLowerCase().includes(q)) return false;
            return true;
        });

        const catNames = ['All', ...state.categories.map(c => c.name)];
        const catPillsHtml = catNames.map(cName => `
            <button type="button" class="pill-choice ${cat === cName ? 'active' : ''}" data-cat="${esc(cName)}">${esc(cName)}</button>
        `).join('');

        const presetsHtml = filteredPresets.length ? filteredPresets.map(p => `
            <button class="preset-card" data-name="${esc(p.name)}" data-price="${p.default_price}">
                <div class="preset-name">${esc(p.name)}</div>
                <div class="preset-price">${rs(p.default_price)}</div>
                <div class="preset-cat-tag">${esc(p.category || 'General')}</div>
            </button>
        `).join('') : `<div class="card-box" style="grid-column:1/-1;text-align:center;color:var(--text-muted)">No matching products</div>`;

        const cartHtml = state.cart.map((c, idx) => `
            <div class="cart-row">
                <div class="cart-item-name">${esc(c.name)}</div>
                <div class="qty-stepper">
                    <button class="step-btn minus" data-idx="${idx}" data-op="dec">&minus;</button>
                    <span class="qty-val">${c.qty}</span>
                    <button class="step-btn" data-idx="${idx}" data-op="inc">+</button>
                </div>
                <input type="number" class="cart-price-input" data-idx="${idx}" value="${Math.round(c.price)}" min="0">
                <button class="trash-btn" data-idx="${idx}" title="Remove">
                    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6"/>
                    </svg>
                </button>
            </div>
        `).join('');

        const walletPills = state.wallets.map(w => `
            <button type="button" class="pill-choice ${Number(state.selectedWalletId) === Number(w.id) ? 'active' : ''}" data-wid="${w.id}">
                <span class="wallet-dot" style="background:${esc(w.color_hex)}"></span>
                ${esc(w.name)}
            </button>
        `).join('');

        const udhaarRemaining = Math.max(0, total - paidVal);
        const customerOptions = state.customers.map(c => `
            <option value="${c.id}" ${Number(state.selectedCustomerId) === Number(c.id) ? 'selected' : ''}>${esc(c.name)} (${esc(c.phone)})</option>
        `).join('');

        $view.innerHTML = `
            <div class="qb-filter-bar">
                <div class="search-wrap">
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
                    </svg>
                    <input type="text" id="qb-search" class="input" placeholder="Search products or category..." value="${esc(state.productSearch)}">
                </div>
                <button class="btn btn-soft" id="btn-manage-products" style="padding:0 12px;white-space:nowrap">Manage</button>
            </div>
            <div class="cat-pills">${catPillsHtml}</div>
            <div class="preset-grid">${presetsHtml}</div>
            <div class="add-preset-row">
                <button class="add-preset-btn" id="btn-add-preset" title="Add Product">+</button>
            </div>

            <div class="custom-item-bar">
                <input type="text" id="qb-other-name" class="input" placeholder="Other item">
                <input type="number" id="qb-other-price" class="input" placeholder="Price" min="0">
                <button class="btn btn-primary" id="qb-other-add" style="padding:0">+</button>
            </div>

            <div class="cart-list">${cartHtml}</div>

            <div class="total-banner">
                <span class="total-banner-label">Total</span>
                <span class="total-banner-val">${rs(total)}</span>
            </div>

            <div class="paid-now-row">
                <span style="font-weight:700;color:var(--text-muted)">Paid now</span>
                <input type="number" id="qb-paid-now" class="input paid-now-input" value="${Math.round(paidVal)}" min="0">
            </div>

            ${udhaarRemaining > 0 ? `
                <div class="card-box" style="border-color:var(--maroon);background:var(--maroon-soft)">
                    <div style="font-weight:800;color:var(--maroon);margin-bottom:6px">
                        Remaining Udhaar: ${rs(udhaarRemaining)}
                    </div>
                    <select id="qb-customer-select" class="input">
                        <option value="">-- Select Customer for Udhaar --</option>
                        ${customerOptions}
                    </select>
                </div>
            ` : ''}

            <div class="wallet-select-pills">${walletPills}</div>

            <button class="btn btn-primary btn-lg" id="btn-save-print-bill">
                <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2">
                    <path d="M6 9V2h12v7M6 18H4a2 2 0 01-2-2v-5a2 2 0 012-2h16a2 2 0 012 2v5a2 2 0 01-2 2h-2"/>
                    <rect x="6" y="14" width="12" height="8"/>
                </svg>
                Save &amp; print bill
            </button>
        `;

        const qbSearch = document.getElementById('qb-search');
        qbSearch.oninput = () => {
            const pos = qbSearch.selectionStart;
            state.productSearch = qbSearch.value;
            renderQuickBill();
            const next = document.getElementById('qb-search');
            if (next) {
                next.focus();
                next.setSelectionRange(pos, pos);
            }
        };

        $view.querySelectorAll('[data-cat]').forEach(btn => {
            btn.onclick = () => {
                state.selectedCategory = btn.dataset.cat;
                renderQuickBill();
            };
        });

        document.getElementById('btn-manage-products').onclick = () => setRoute('home', 'products');

        $view.querySelectorAll('.preset-card').forEach(btn => {
            btn.onclick = () => addToCart(btn.dataset.name, btn.dataset.price);
        });

        document.getElementById('btn-add-preset').onclick = () => {
            openProductModal(null, () => renderQuickBill());
        };

        document.getElementById('qb-other-add').onclick = () => {
            const nameEl = document.getElementById('qb-other-name');
            const priceEl = document.getElementById('qb-other-price');
            const name = nameEl.value.trim();
            const price = Number(priceEl.value) || 0;
            if (!name) return toast('Enter item name');
            addToCart(name, price);
        };

        $view.querySelectorAll('.step-btn').forEach(btn => {
            btn.onclick = () => {
                const idx = Number(btn.dataset.idx);
                const item = state.cart[idx];
                if (!item) return;
                if (btn.dataset.op === 'inc') {
                    item.qty += 1;
                    item.price = item.qty * item.unitPrice;
                } else {
                    if (item.qty > 1) {
                        item.qty -= 1;
                        item.price = item.qty * item.unitPrice;
                    } else {
                        state.cart.splice(idx, 1);
                    }
                }
                renderQuickBill();
            };
        });

        $view.querySelectorAll('.cart-price-input').forEach(inp => {
            inp.onchange = () => {
                const idx = Number(inp.dataset.idx);
                if (state.cart[idx]) {
                    state.cart[idx].price = Math.max(0, Number(inp.value) || 0);
                    renderQuickBill();
                }
            };
        });

        $view.querySelectorAll('.trash-btn').forEach(btn => {
            btn.onclick = () => {
                state.cart.splice(Number(btn.dataset.idx), 1);
                renderQuickBill();
            };
        });

        const paidEl = document.getElementById('qb-paid-now');
        paidEl.oninput = () => {
            state.paidNowEdited = true;
            const currentVal = Number(paidEl.value) || 0;
            if (currentVal < total && !document.getElementById('qb-customer-select')) {
                renderQuickBill();
                const newPaid = document.getElementById('qb-paid-now');
                if (newPaid) { newPaid.value = currentVal; newPaid.focus(); }
            }
        };

        $view.querySelectorAll('.wallet-select-pills .pill-choice[data-wid]').forEach(pill => {
            pill.onclick = () => {
                state.selectedWalletId = Number(pill.dataset.wid);
                renderQuickBill();
            };
        });

        const custSel = document.getElementById('qb-customer-select');
        if (custSel) {
            custSel.onchange = () => { state.selectedCustomerId = custSel.value; };
        }

        document.getElementById('btn-save-print-bill').onclick = async () => {
            if (!state.cart.length) return toast('Add at least one item');
            const finalPaid = Number(document.getElementById('qb-paid-now').value) || 0;
            const rem = Math.max(0, total - finalPaid);
            const cid = custSel ? custSel.value : null;
            if (rem > 0 && !cid) {
                return toast('Please select a customer for remaining Udhaar');
            }
            try {
                const res = await api('save_bill', {
                    method: 'POST',
                    body: {
                        items: state.cart,
                        paid_now: finalPaid,
                        wallet_id: state.selectedWalletId,
                        customer_id: cid || null,
                    }
                });
                state.cart = [];
                state.paidNowEdited = false;
                state.selectedCustomerId = null;
                setRoute('home', null);
                showBillPrintModal(res.bill, true);
            } catch (err) {
                toast(err.message);
            }
        };
    }

    // ==================== UDHAAR KHATA ====================
    function renderUdhaar(searchQuery = '') {
        const filtered = state.customers.filter(c => {
            if (!searchQuery) return true;
            const q = searchQuery.toLowerCase();
            return c.name.toLowerCase().includes(q) || (c.phone || '').toLowerCase().includes(q);
        });

        const listHtml = filtered.length ? filtered.map(c => `
            <div class="list-card" data-cid="${c.id}">
                <div class="list-left">
                    <div class="avatar-circle">${esc((c.name || 'C')[0].toUpperCase())}</div>
                    <div>
                        <div class="list-title">${esc(c.name)}</div>
                        <div class="list-sub">${esc(c.phone || 'No phone')}</div>
                    </div>
                </div>
                <div class="list-amt ${Number(c.balance) > 0 ? 'amt-red' : 'amt-green'}">${rs(c.balance)}</div>
            </div>
        `).join('') : `<div class="card-box" style="text-align:center;color:var(--text-muted)">No customers found.</div>`;

        $view.innerHTML = `
            <section class="udhaar-banner">
                <div class="udhaar-banner-label">Total udhaar in the market</div>
                <div class="udhaar-banner-amt">${rs(state.stats.total_udhaar)}</div>
            </section>

            <div class="search-add-row">
                <div class="search-wrap">
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
                    </svg>
                    <input type="text" id="udhaar-search" class="input" placeholder="Search" value="${esc(searchQuery)}">
                </div>
                <button class="btn btn-primary" id="btn-add-customer" style="padding:0" title="Add Customer">
                    <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="2">
                        <path d="M16 21v-2a4 4 0 00-4-4H5a4 4 0 00-4 4v2"/><circle cx="8.5" cy="7" r="4"/>
                        <path d="M20 8v6M23 11h-6"/>
                    </svg>
                </button>
            </div>

            <div class="list-stack">${listHtml}</div>
        `;

        const sInput = document.getElementById('udhaar-search');
        sInput.oninput = () => {
            const pos = sInput.selectionStart;
            renderUdhaar(sInput.value);
            const next = document.getElementById('udhaar-search');
            next.focus();
            next.setSelectionRange(pos, pos);
        };

        document.getElementById('btn-add-customer').onclick = () => {
            openModal('Add Udhaar Customer', `
                <div class="field"><label>Customer / Shop Name</label><input id="nc-name" class="input" placeholder="e.g. Bilal Mobile"></div>
                <div class="field"><label>Phone Number</label><input id="nc-phone" type="tel" class="input" placeholder="03001234567"></div>
                <div class="field"><label>Opening Udhaar (Rs)</label><input id="nc-open" type="number" class="input" value="0" min="0"></div>
                <button class="btn btn-primary btn-lg" id="nc-save">Save Customer</button>
            `);
            document.getElementById('nc-save').onclick = async () => {
                const name = document.getElementById('nc-name').value.trim();
                const phone = document.getElementById('nc-phone').value.trim();
                const opening = Number(document.getElementById('nc-open').value) || 0;
                if (!name) return toast('Customer name required');
                await api('add_customer', { method: 'POST', body: { name, phone, opening_balance: opening } });
                closeModal();
                renderUdhaar();
                toast('Customer added');
            };
        };

        $view.querySelectorAll('.list-card[data-cid]').forEach(card => {
            card.onclick = async () => {
                const data = await api('customer_ledger', { query: 'id=' + card.dataset.cid });
                state.activeCustomer = data.customer;
                state.activeCustomerEntries = data.entries;
                setRoute('home', 'customer_ledger');
            };
        });
    }

    function renderCustomerLedger() {
        const c = state.activeCustomer;
        if (!c) return setRoute('home', 'udhaar');
        const entriesHtml = state.activeCustomerEntries.length ? state.activeCustomerEntries.map(e => `
            <div class="list-card" data-kind="udhaar" data-id="${e.id}">
                <div>
                    <div class="list-title">${e.type === 'gave' ? 'Gave Udhaar' : 'Received Payment'} · ${esc(e.wallet_name || 'Credit Only')}</div>
                    <div class="list-sub">${esc(e.note || '')} · ${esc(e.created_at)}</div>
                </div>
                <div class="list-amt ${e.type === 'gave' ? 'amt-red' : 'amt-green'}">
                    ${e.type === 'gave' ? '+' : '-'}${rs(e.amount)}
                </div>
            </div>
        `).join('') : `<div class="card-box" style="text-align:center;color:var(--text-muted)">No entries yet.</div>`;

        $view.innerHTML = `
            <section class="udhaar-banner">
                <div class="udhaar-banner-label">${esc(c.phone || 'Customer Balance')}</div>
                <div class="udhaar-banner-amt">${rs(c.balance)}</div>
            </section>
            <div class="bank-btn-grid-2" style="margin-bottom:10px;margin-top:0">
                <button class="btn btn-maroon" id="btn-gave-udhaar">+ Give Udhaar</button>
                <button class="btn btn-primary" id="btn-got-payment">Receive Payment</button>
            </div>
            ${Number(c.balance) > 0 && c.phone ? `<button class="btn btn-whatsapp btn-lg" id="btn-wa-reminder" style="margin-bottom:14px;padding:10px 14px;font-size:13.5px">Send WhatsApp Payment Reminder</button>` : ''}
            <div class="section-head">
                <span class="section-title">Ledger History</span>
                <button class="btn btn-soft" id="btn-print-ledger" style="padding:6px 12px;font-size:12px">Print Ledger</button>
            </div>
            <div class="list-stack">${entriesHtml}</div>
        `;

        const openEntryModal = (type) => {
            const walletOpts = state.wallets.map(w => `<option value="${w.id}">${esc(w.name)} (${rs(w.balance)})</option>`).join('');
            openModal(type === 'gave' ? 'Give Udhaar' : 'Receive Payment', `
                <div class="field"><label>Amount (Rs)</label><input id="ue-amt" type="number" class="input" placeholder="500" min="1"></div>
                <div class="field">
                    <label>${type === 'gave' ? 'Source Account (Where money/load is given from)' : 'Deposit into Account'}</label>
                    <select id="ue-wallet" class="input">
                        ${type === 'gave' ? '<option value="">Credit Only / Goods (No Wallet Deduction)</option>' : ''}
                        ${walletOpts}
                    </select>
                </div>
                <div class="field"><label>Note (Optional)</label><input id="ue-note" class="input" placeholder="e.g. ${type === 'gave' ? 'Cash udhaar / Mobile load' : 'Cash received'}"></div>
                <button class="btn ${type === 'gave' ? 'btn-maroon' : 'btn-primary'} btn-lg" id="ue-save">Save Entry</button>
            `);
            document.getElementById('ue-save').onclick = async () => {
                const amount = Number(document.getElementById('ue-amt').value) || 0;
                const note = document.getElementById('ue-note').value.trim();
                const walletEl = document.getElementById('ue-wallet');
                if (amount <= 0) return toast('Enter valid amount');
                try {
                    const res = await api('add_udhaar_entry', {
                        method: 'POST',
                        body: { customer_id: c.id, type, amount, note, wallet_id: walletEl && walletEl.value ? walletEl.value : null }
                    });
                    state.activeCustomer = res.customer;
                    state.activeCustomerEntries = res.entries;
                    closeModal();
                    renderCustomerLedger();
                    toast('Saved');
                } catch (err) {
                    toast(err.message);
                }
            };
        };

        const waBtn = document.getElementById('btn-wa-reminder');
        if (waBtn) {
            waBtn.onclick = () => {
                let digits = String(c.phone || '').replace(/\D/g, '');
                if (digits.startsWith('0')) digits = '92' + digits.slice(1);
                const msg = `Assalam-o-Alaikum ${c.name}, aap ka ${state.settings.shop_name || 'hamari shop'} par Udhaar balance ${rs(c.balance)} hai. Meherbani farma kar ada kar dein. Shukriya!`;
                window.open(`https://wa.me/${digits}?text=${encodeURIComponent(msg)}`, '_blank');
            };
        }

        document.getElementById('btn-gave-udhaar').onclick = () => openEntryModal('gave');
        document.getElementById('btn-got-payment').onclick = () => openEntryModal('got');
        document.getElementById('btn-print-ledger').onclick = () => {
            const entries = state.activeCustomerEntries || [];
            const rowsHtml = entries.length ? entries.map(e => `
                <div class="tp-row">
                    <span>${e.type === 'gave' ? 'Udhaar' : 'Paid'} · ${esc(EscPosBuilder.formatDateTime(e.created_at))}</span>
                    <span>${e.type === 'gave' ? '+' : '-'}${rs(e.amount)}</span>
                </div>
                ${e.note ? `<div style="font-size:11px;color:#555;margin-bottom:2px">${esc(e.note)}</div>` : ''}
            `).join('') : `<div class="tp-center">No entries</div>`;

            const ledgerHtml = `
                <div class="thermal-paper">
                    ${buildShopHeaderHtml()}
                    <div class="tp-center"><strong>CUSTOMER LEDGER</strong></div>
                    <div class="tp-sep"></div>
                    <div class="tp-row"><span>Customer</span><span>${esc(c.name)}</span></div>
                    ${c.phone ? `<div class="tp-row"><span>Phone</span><span>${esc(c.phone)}</span></div>` : ''}
                    <div class="tp-row"><span>Printed</span><span>${esc(EscPosBuilder.formatDateTime())}</span></div>
                    <div class="tp-sep"></div>
                    ${rowsHtml}
                    <div class="tp-sep"></div>
                    <div class="tp-row tp-total"><span>NET BALANCE</span><span>${rs(c.balance)}</span></div>
                    ${buildShopFooterHtml()}
                </div>
            `;
            openPrintModal(`Ledger: ${c.name}`, ledgerHtml, () => EscPosBuilder.buildCustomerLedger(c, entries, state.settings));
        };
        $view.querySelectorAll('.list-card[data-kind="udhaar"]').forEach(card => {
            card.onclick = () => openVoucher('udhaar', card.dataset.id);
        });
    }

    // ==================== REGISTER ====================
    async function renderRegister() {
        $view.innerHTML = `<div class="card-box" style="text-align:center;color:var(--text-muted)">Loading register...</div>`;
        const res = await api('register', { query: `filter=${encodeURIComponent(state.registerFilter)}&q=${encodeURIComponent(state.registerSearch)}` });
        const filters = [
            ['all', 'All'], ['bill', 'Bills'], ['bank', 'Bank Receipts'], ['wallet', 'Wallets'], ['udhaar', 'Udhaar']
        ].map(([k, lbl]) => `
            <button class="pill-choice ${state.registerFilter === k ? 'active' : ''}" data-rf="${k}">${lbl}</button>
        `).join('');

        const rowsHtml = res.entries.length ? res.entries.map(r => `
            <div class="list-card" data-kind="${esc(r.kind)}" data-id="${r.id}">
                <div class="list-left">
                    <div class="avatar-circle">${esc((r.kind || 'T')[0].toUpperCase())}</div>
                    <div style="min-width:0">
                        <div class="list-title">${esc(r.title)}</div>
                        <div class="list-sub">${esc(r.subtitle)} · ${esc(r.created_at)}</div>
                    </div>
                </div>
                <div class="list-amt ${r.kind === 'udhaar' ? 'amt-red' : 'amt-green'}">${rs(r.amount)}</div>
            </div>
        `).join('') : `<div class="card-box" style="text-align:center;color:var(--text-muted)">No matching records.</div>`;

        $view.innerHTML = `
            <div class="field"><input id="reg-search" class="input" placeholder="Search register..." value="${esc(state.registerSearch)}"></div>
            <div class="wallet-select-pills">${filters}</div>
            <div class="list-stack">${rowsHtml}</div>
        `;

        document.getElementById('reg-search').onchange = (e) => {
            state.registerSearch = e.target.value;
            renderRegister();
        };
        $view.querySelectorAll('[data-rf]').forEach(btn => {
            btn.onclick = () => {
                state.registerFilter = btn.dataset.rf;
                renderRegister();
            };
        });
        $view.querySelectorAll('.list-card[data-kind]').forEach(card => {
            card.onclick = () => openVoucher(card.dataset.kind, card.dataset.id);
        });
    }

    // ==================== WALLETS ====================
    function renderWallets() {
        const total = state.wallets.reduce((s, w) => s + (Number(w.balance) || 0), 0);
        const listHtml = state.wallets.map(w => `
            <div class="list-card" data-wid="${w.id}">
                <div class="list-left">
                    <span class="wallet-dot" style="width:14px;height:14px;background:${esc(w.color_hex)}"></span>
                    <div>
                        <div class="list-title">${esc(w.name)}</div>
                        <div class="list-sub">${esc((w.type || 'account').toUpperCase())}${w.account_number ? ' · ' + esc(w.account_number) : ''}</div>
                    </div>
                </div>
                <div class="list-amt amt-green">${rs(w.balance)}</div>
            </div>
        `).join('');

        $view.innerHTML = `
            <section class="hero-card">
                <div class="hero-label">Total Balance Across All Wallets</div>
                <div class="hero-amount">${rs(total)}</div>
            </section>
            <div class="action-grid-3">
                <button class="btn btn-primary" id="w-in">+ Cash In</button>
                <button class="btn btn-danger-soft" id="w-out">- Cash Out</button>
                <button class="btn btn-soft" id="w-transfer">Transfer</button>
            </div>
            <div class="section-head">
                <span class="section-title">Your Wallets</span>
                <button class="section-link" id="w-add">+ Add Wallet</button>
            </div>
            <div class="list-stack">${listHtml}</div>
        `;

        const walletOpts = state.wallets.map(w => `<option value="${w.id}">${esc(w.name)} (${rs(w.balance)})</option>`).join('');

        document.getElementById('w-in').onclick = () => {
            openModal('Cash In / Add Income', `
                <div class="field"><label>Wallet</label><select id="wt-to" class="input">${walletOpts}</select></div>
                <div class="field"><label>Category</label>
                    <select id="wt-cat" class="input">
                        <option>Sales</option>
                        <option>Commission / Profit</option>
                        <option>Service Fee</option>
                        <option>Opening Balance</option>
                        <option>Other Income</option>
                    </select>
                </div>
                <div class="field"><label>Amount (Rs)</label><input id="wt-amt" type="number" class="input" min="1"></div>
                <div class="field"><label>Note</label><input id="wt-note" class="input" placeholder="e.g. Commission / Cash in"></div>
                <button class="btn btn-primary btn-lg" id="wt-save">Save Cash In</button>
            `);
            document.getElementById('wt-save').onclick = async () => {
                try {
                    await api('wallet_tx', { method: 'POST', body: { type: 'in', to_wallet_id: document.getElementById('wt-to').value, category: document.getElementById('wt-cat').value, amount: document.getElementById('wt-amt').value, note: document.getElementById('wt-note').value } });
                    closeModal(); renderWallets(); toast('Income added');
                } catch (err) { toast(err.message); }
            };
        };

        document.getElementById('w-out').onclick = () => {
            openModal('Cash Out / Expense', `
                <div class="field"><label>From Wallet</label><select id="wt-from" class="input">${walletOpts}</select></div>
                <div class="field"><label>Expense Category</label>
                    <select id="wt-cat" class="input">
                        <option>Stock Purchase</option>
                        <option>Shop Rent</option>
                        <option>Electricity / Bills</option>
                        <option>Salary / Staff</option>
                        <option>Food / Tea</option>
                        <option>Transport</option>
                        <option>Personal Expense</option>
                        <option>Other Expense</option>
                    </select>
                </div>
                <div class="field"><label>Amount (Rs)</label><input id="wt-amt" type="number" class="input" min="1"></div>
                <div class="field"><label>Note</label><input id="wt-note" class="input" placeholder="e.g. Shop expense"></div>
                <button class="btn btn-maroon btn-lg" id="wt-save">Save Expense</button>
            `);
            document.getElementById('wt-save').onclick = async () => {
                try {
                    await api('wallet_tx', { method: 'POST', body: { type: 'out', from_wallet_id: document.getElementById('wt-from').value, category: document.getElementById('wt-cat').value, amount: document.getElementById('wt-amt').value, note: document.getElementById('wt-note').value } });
                    closeModal(); renderWallets(); toast('Expense recorded');
                } catch (err) { toast(err.message); }
            };
        };

        document.getElementById('w-transfer').onclick = () => {
            openModal('Transfer Between Wallets', `
                <div class="field"><label>From Wallet</label><select id="wt-from" class="input">${walletOpts}</select></div>
                <div class="field"><label>To Wallet</label><select id="wt-to" class="input">${walletOpts}</select></div>
                <div class="field"><label>Amount (Rs)</label><input id="wt-amt" type="number" class="input" min="1"></div>
                <div class="field"><label>Note</label><input id="wt-note" class="input" placeholder="e.g. Cash deposit"></div>
                <button class="btn btn-primary btn-lg" id="wt-save">Confirm Transfer</button>
            `);
            document.getElementById('wt-save').onclick = async () => {
                try {
                    await api('wallet_tx', { method: 'POST', body: { type: 'transfer', from_wallet_id: document.getElementById('wt-from').value, to_wallet_id: document.getElementById('wt-to').value, amount: document.getElementById('wt-amt').value, note: document.getElementById('wt-note').value } });
                    closeModal(); renderWallets(); toast('Transfer recorded');
                } catch (err) { toast(err.message); }
            };
        };

        document.getElementById('w-add').onclick = () => {
            openAccountModal(null, () => renderWallets());
        };

        $view.querySelectorAll('.list-card[data-wid]').forEach(card => {
            card.onclick = async () => {
                const res = await api('wallet_ledger', { query: 'id=' + card.dataset.wid });
                state.activeWallet = res.wallet;
                state.activeWalletEntries = res.entries;
                setRoute('wallets', 'wallet_ledger');
            };
        });
    }

    // ==================== REPORTS ====================
    function buildDailySvgChart(series) {
        const maxVal = Math.max(100, ...series.map(d => Math.max(Number(d.income) || 0, Number(d.expense) || 0)));
        const w = 320, h = 130, padB = 22, padT = 10, barW = 12;
        const chartH = h - padB - padT;
        const step = w / Math.max(1, series.length);
        const bars = series.map((d, i) => {
            const xBase = i * step + (step - (barW * 2 + 4)) / 2;
            const incH = Math.round(((Number(d.income) || 0) / maxVal) * chartH);
            const expH = Math.round(((Number(d.expense) || 0) / maxVal) * chartH);
            return `
                <rect x="${xBase}" y="${padT + chartH - incH}" width="${barW}" height="${Math.max(2, incH)}" rx="3" fill="#134632"/>
                <rect x="${xBase + barW + 4}" y="${padT + chartH - expH}" width="${barW}" height="${Math.max(2, expH)}" rx="3" fill="#C62828"/>
                <text x="${xBase + barW + 2}" y="${h - 5}" text-anchor="middle" font-size="10" fill="#6B7280">${esc(d.day)}</text>
            `;
        }).join('');
        return `<svg viewBox="0 0 ${w} ${h}" width="100%" height="${h}">${bars}</svg>`;
    }

    async function renderReports() {
        $view.innerHTML = `<div class="card-box" style="text-align:center;color:var(--text-muted)">Loading reports...</div>`;
        const rep = await api('reports', { query: 'range=' + state.reportRange });
        const ranges = [['today', 'Today'], ['week', '7 Days'], ['month', 'Month'], ['all', 'All Time']].map(([k, lbl]) => `
            <button class="pill-choice ${state.reportRange === k ? 'active' : ''}" data-rr="${k}">${lbl}</button>
        `).join('');

        const cf = rep.cashflow || { total_income: rep.sales.paid, expenses: 0, net_cashflow: rep.sales.paid };
        const maxExpCat = Math.max(1, ...(rep.expense_categories || []).map(x => Number(x.total) || 0));
        const expCatHtml = (rep.expense_categories || []).length ? rep.expense_categories.map(ec => {
            const pct = Math.round(((Number(ec.total) || 0) / maxExpCat) * 100);
            return `
                <div class="bar-row">
                    <div class="bar-row-top"><span>${esc(ec.category)}</span><span class="amt-red">${rs(ec.total)}</span></div>
                    <div class="bar-track"><div class="bar-fill red" style="width:${pct}%"></div></div>
                </div>
            `;
        }).join('') : `<div style="font-size:12.5px;color:var(--text-muted)">No expenses recorded in this period.</div>`;

        const maxSalesCat = Math.max(1, ...(rep.sales_categories || []).map(x => Number(x.total) || 0));
        const salesCatHtml = (rep.sales_categories || []).length ? rep.sales_categories.map(sc => {
            const pct = Math.round(((Number(sc.total) || 0) / maxSalesCat) * 100);
            return `
                <div class="bar-row">
                    <div class="bar-row-top"><span>${esc(sc.category)}</span><span class="amt-green">${rs(sc.total)}</span></div>
                    <div class="bar-track"><div class="bar-fill" style="width:${pct}%"></div></div>
                </div>
            `;
        }).join('') : `<div style="font-size:12.5px;color:var(--text-muted)">No sales in this period.</div>`;

        const topHtml = rep.top_items.length ? rep.top_items.map(it => `
            <div class="list-card" style="cursor:default">
                <div><div class="list-title">${esc(it.item_name)}</div><div class="list-sub">Qty: ${it.qty}</div></div>
                <div class="list-amt amt-green">${rs(it.revenue)}</div>
            </div>
        `).join('') : `<div class="card-box" style="color:var(--text-muted)">No sales in this period.</div>`;

        const closingsHtml = (rep.closings || []).length ? rep.closings.slice(0, 6).map(cl => {
            const v = Number(cl.variance_total) || 0;
            const vTxt = v === 0 ? 'Balanced' : (v > 0 ? `+${rs(v)}` : rs(v));
            return `
                <div class="list-card" style="cursor:default">
                    <div>
                        <div class="list-title">${esc(cl.closing_date)} · ${cl.receipts_count} receipts</div>
                        <div class="list-sub">Earned: ${rs(cl.earned_total)} · Variance: ${vTxt}</div>
                    </div>
                    <div class="list-amt ${v < 0 ? 'amt-red' : 'amt-green'}">${vTxt}</div>
                </div>
            `;
        }).join('') : `<div class="card-box" style="color:var(--text-muted)">No day closings yet.</div>`;

        $view.innerHTML = `
            <div class="wallet-select-pills">${ranges}</div>
            <div class="stats-2">
                <div class="stat-mini"><div class="stat-mini-label">Total Income</div><div class="stat-mini-val amt-green">${rs(cf.total_income)}</div></div>
                <div class="stat-mini"><div class="stat-mini-label">Total Expenses</div><div class="stat-mini-val amt-red">${rs(cf.expenses)}</div></div>
                <div class="stat-mini"><div class="stat-mini-label">Net Cashflow</div><div class="stat-mini-val ${cf.net_cashflow < 0 ? 'amt-red' : 'amt-green'}">${rs(cf.net_cashflow)}</div></div>
                <div class="stat-mini"><div class="stat-mini-label">Total Sales (${rep.sales.cnt})</div><div class="stat-mini-val">${rs(rep.sales.total)}</div></div>
                <div class="stat-mini"><div class="stat-mini-label">Udhaar Issued</div><div class="stat-mini-val amt-red">${rs(rep.udhaar_summary.gave)}</div></div>
                <div class="stat-mini"><div class="stat-mini-label">Udhaar Collected</div><div class="stat-mini-val amt-green">${rs(rep.udhaar_summary.got)}</div></div>
            </div>

            <div class="chart-card">
                <div class="chart-head">
                    <span>7-Day Cashflow</span>
                    <div class="chart-legend">
                        <span><span class="legend-dot" style="background:#134632"></span>Income</span>
                        <span><span class="legend-dot" style="background:#C62828"></span>Expense</span>
                    </div>
                </div>
                ${buildDailySvgChart(rep.daily_chart || [])}
            </div>

            <div class="chart-card">
                <div class="chart-head"><span>Sales by Category</span></div>
                ${salesCatHtml}
            </div>

            <div class="chart-card">
                <div class="chart-head"><span>Expense Breakdown</span></div>
                ${expCatHtml}
            </div>

            <div class="section-head"><span class="section-title">Top Selling Items</span></div>
            <div class="list-stack" style="margin-bottom:14px">${topHtml}</div>

            <div class="section-head"><span class="section-title">Audited Day Closings</span></div>
            <div class="list-stack" style="margin-bottom:14px">${closingsHtml}</div>
        `;

        $view.querySelectorAll('[data-rr]').forEach(btn => {
            btn.onclick = () => { state.reportRange = btn.dataset.rr; renderReports(); };
        });
    }

    // ==================== CLOSE THE DAY (AUDITED RECONCILIATION) ====================
    function renderCloseDay() {
        const wRows = state.wallets.map(w => `
            <div class="audit-row">
                <div>
                    <div class="audit-name">${esc(w.name)}</div>
                    <div class="audit-exp">Expected: ${rs(w.balance)}</div>
                </div>
                <input type="number" class="input audit-actual-input" data-wid="${w.id}" data-exp="${w.balance}" value="${Math.round(w.balance)}" style="padding:7px 9px;text-align:right;font-weight:700">
                <div class="audit-var amt-green" id="audit-var-${w.id}">Balanced</div>
            </div>
        `).join('');

        $view.innerHTML = `
            <section class="hero-card">
                <div class="hero-label">Today's Summary</div>
                <div class="hero-amount">${rs(state.stats.earned_today)}</div>
                <div class="hero-sub-grid">
                    <div class="hero-sub-box"><div class="hero-sub-label">Moved today</div><div class="hero-sub-val">${rs(state.stats.moved_today)}</div></div>
                    <div class="hero-sub-box"><div class="hero-sub-label">Receipts</div><div class="hero-sub-val">${state.stats.receipts_today}</div></div>
                </div>
            </section>
            <div class="card-box">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
                    <strong>Account Audit (Expected vs Actual)</strong>
                    <span id="audit-total-var" class="amt-green" style="font-size:12.5px;font-weight:800">All Balanced</span>
                </div>
                ${wRows}
            </div>
            <div class="card-box">
                <div class="field" style="margin-bottom:0"><label>Audit / Closing Note (Optional)</label><input id="cd-note" class="input" placeholder="All accounts verified"></div>
            </div>
            <button class="btn btn-primary btn-lg" id="btn-confirm-close">Confirm Audit &amp; Print Day Closing</button>
        `;

        const updateVariance = () => {
            let totalVar = 0;
            $view.querySelectorAll('.audit-actual-input').forEach(inp => {
                const wid = inp.dataset.wid;
                const exp = Number(inp.dataset.exp) || 0;
                const act = Number(inp.value) || 0;
                const v = act - exp;
                totalVar += v;
                const varEl = document.getElementById('audit-var-' + wid);
                if (varEl) {
                    varEl.textContent = v === 0 ? 'Balanced' : (v > 0 ? `+${rs(v)}` : rs(v));
                    varEl.className = 'audit-var ' + (v < 0 ? 'amt-red' : 'amt-green');
                }
            });
            const totEl = document.getElementById('audit-total-var');
            if (totEl) {
                totEl.textContent = totalVar === 0 ? 'All Balanced' : `Variance: ${totalVar > 0 ? '+' : ''}${rs(totalVar)}`;
                totEl.className = totalVar < 0 ? 'amt-red' : 'amt-green';
            }
        };

        $view.querySelectorAll('.audit-actual-input').forEach(inp => {
            inp.oninput = updateVariance;
        });

        document.getElementById('btn-confirm-close').onclick = async () => {
            const actualBalances = {};
            $view.querySelectorAll('.audit-actual-input').forEach(inp => {
                actualBalances[inp.dataset.wid] = inp.value;
            });
            const res = await api('close_day', {
                method: 'POST',
                body: { actual_balances: actualBalances, note: document.getElementById('cd-note').value }
            });
            setRoute('home', null);
            toast('Day audited, closed & counters reset');
            const c = res.closing;
            const html = `
                <div class="thermal-paper">
                    <div class="tp-center tp-shop">${esc(state.settings.shop_name)}</div>
                    <div class="tp-center">AUDITED DAY CLOSING</div>
                    <div class="tp-sep-double"></div>
                    <div class="tp-row"><span>Date</span><span>${esc(c.closing_date)}</span></div>
                    <div class="tp-row"><span>Earned Today</span><span>${rs(c.earned_total)}</span></div>
                    <div class="tp-row"><span>Moved Today</span><span>${rs(c.moved_total)}</span></div>
                    <div class="tp-row"><span>Receipts</span><span>${c.receipts_count}</span></div>
                    <div class="tp-sep"></div>
                    ${(c.wallets || []).map(w => `<div class="tp-row"><span>${esc(w.name)}</span><span>${rs(w.actual ?? w.balance)}</span></div>`).join('')}
                    <div class="tp-sep"></div>
                    <div class="tp-row"><span>Total Variance</span><span>${Number(c.variance_total) === 0 ? 'Balanced' : rs(c.variance_total)}</span></div>
                    <div class="tp-sep-double"></div>
                </div>
            `;
            openPrintModal('Audited Day Closing', html, () => EscPosBuilder.buildClosing(c, state.settings));
        };
    }

    // ==================== RECEIPT OCR PARSER & TYPE BANK RECEIPT ====================
    function parsePakistaniReceiptText(rawText) {
        const text = String(rawText || '').replace(/\r/g, '\n');
        const lower = text.toLowerCase();
        const out = { bank_name: '', tx_type: 'Send Money', party_name: '', account_number: '', amount: '', fee: '0', tid: '' };

        const banks = [
            ['JazzCash', /jazz\s*cash/i],
            ['Easypaisa', /easy\s*paisa/i],
            ['SadaPay', /sada\s*pay/i],
            ['NayaPay', /naya\s*pay/i],
            ['Meezan Bank', /meezan/i],
            ['HBL', /\bhbl\b|habib\s*bank/i],
            ['UBL', /\bubl\b|united\s*bank/i],
            ['Bank Alfalah', /alfalah/i],
            ['MCB', /\bmcb\b/i],
            ['Allied Bank', /allied|\babl\b/i],
            ['Raast', /\braast\b/i],
        ];
        for (const [name, rx] of banks) {
            if (rx.test(text)) { out.bank_name = name; break; }
        }
        if (/received|money\s*received|credited|deposited/i.test(lower)) {
            out.tx_type = 'Receive Money';
        } else if (/bill\s*payment|utility|lesco|iesco|sui\s*gas/i.test(lower)) {
            out.tx_type = 'Bill Payment';
        } else if (/mobile\s*load|easyload|jazzload|topup/i.test(lower)) {
            out.tx_type = 'Mobile Load';
        }

        const amtMatch = text.match(/(?:Rs\.?|PKR)\s*([0-9,]+(?:\.[0-9]{1,2})?)/i)
            || text.match(/Amount[:\s]+([0-9,]+(?:\.[0-9]{1,2})?)/i);
        if (amtMatch) {
            out.amount = String(Math.round(Number(amtMatch[1].replace(/,/g, '')) || 0) || '');
        }

        const feeMatch = text.match(/(?:Fee|Charges)[:\s]*(?:Rs\.?|PKR)?\s*([0-9,]+(?:\.[0-9]{1,2})?)/i);
        if (feeMatch) {
            out.fee = String(Math.round(Number(feeMatch[1].replace(/,/g, '')) || 0));
        }

        const tidMatch = text.match(/(?:TID|Trx\s*ID|Transaction\s*ID|Ref(?:erence)?(?:\s*No\.?|\s*#)?)[:\s#]*([A-Z0-9-]{6,22})/i);
        if (tidMatch) out.tid = tidMatch[1].trim();

        const phoneMatch = text.match(/(?:\+?92|0)3[0-9]{2}[-\s]?[0-9]{7}/);
        const ibanMatch = text.match(/PK[0-9]{2}[A-Z]{4}[0-9]{16}/i);
        if (phoneMatch) out.account_number = phoneMatch[0].replace(/[-\s]/g, '');
        else if (ibanMatch) out.account_number = ibanMatch[0];

        const partyMatch = text.match(/(?:To|Receiver|Beneficiary|From|Sender|Name)[:\s]+([A-Za-z][A-Za-z .]{2,32})/i);
        if (partyMatch) out.party_name = partyMatch[1].split('\n')[0].trim();

        return out;
    }

    const pendingOcrResolvers = {};
    window.onRaseedOcrResult = function (reqId, text) {
        if (pendingOcrResolvers[reqId]) {
            pendingOcrResolvers[reqId](text || '');
            delete pendingOcrResolvers[reqId];
        }
    };

    function runOcrOnFile(file) {
        return new Promise((resolve) => {
            if (!window.RaseedAndroid || typeof window.RaseedAndroid.ocrImage !== 'function') {
                return resolve('');
            }
            const reader = new FileReader();
            reader.onload = () => {
                const reqId = 'ocr_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
                const timer = setTimeout(() => {
                    delete pendingOcrResolvers[reqId];
                    resolve('');
                }, 8000);
                pendingOcrResolvers[reqId] = (txt) => {
                    clearTimeout(timer);
                    resolve(txt);
                };
                window.RaseedAndroid.ocrImage(reqId, reader.result);
            };
            reader.onerror = () => resolve('');
            reader.readAsDataURL(file);
        });
    }

    function renderTypeReceipt(prefill = {}) {
        const walletOpts = `<option value="">-- Don't adjust wallet --</option>` + state.wallets.map(w => `<option value="${w.id}">${esc(w.name)} (${rs(w.balance)})</option>`).join('');
        const txTypes = ['Send Money', 'Receive Money', 'Bill Payment', 'Mobile Load'];
        const txOpts = txTypes.map(t => `<option ${prefill.tx_type === t ? 'selected' : ''}>${t}</option>`).join('');
        $view.innerHTML = `
            <div style="display:flex;justify-content:flex-end;margin-bottom:8px">
                <button type="button" class="btn btn-soft" id="tr-paste-sms" style="padding:7px 12px;font-size:12.5px">Paste SMS / Receipt Text to Auto-Fill</button>
            </div>
            <div class="card-box">
                <div class="field"><label>Bank / Wallet Name</label><input id="tr-bank" class="input" value="${esc(prefill.bank_name || 'JazzCash')}" placeholder="JazzCash / Easypaisa / Meezan"></div>
                <div class="field"><label>Transaction Type</label>
                    <select id="tr-type" class="input">${txOpts}</select>
                </div>
                <div class="field"><label>Recipient / Sender Name</label><input id="tr-party" class="input" value="${esc(prefill.party_name || '')}" placeholder="e.g. Muhammad Ali"></div>
                <div class="field"><label>Account / Mobile Number</label><input id="tr-acc" class="input" value="${esc(prefill.account_number || '')}" placeholder="03001234567"></div>
                <div class="stats-2">
                    <div class="field"><label>Amount (Rs)</label><input id="tr-amt" type="number" class="input" value="${esc(prefill.amount || '')}" placeholder="5000"></div>
                    <div class="field"><label>Fee / Charges</label><input id="tr-fee" type="number" class="input" value="${esc(prefill.fee || '0')}"></div>
                </div>
                <div class="field"><label>TID / Reference #</label><input id="tr-tid" class="input" value="${esc(prefill.tid || '')}" placeholder="e.g. 0845123987"></div>
                <div class="field" style="margin-bottom:0"><label>Update Wallet Balance (Optional)</label><select id="tr-wallet" class="input">${walletOpts}</select></div>
            </div>
            <button class="btn btn-primary btn-lg" id="tr-save-print">Save &amp; Print Receipt</button>
        `;

        const pasteBtn = document.getElementById('tr-paste-sms');
        if (pasteBtn) {
            pasteBtn.onclick = () => {
                openModal('Paste SMS / Receipt Text', `
                    <div class="field"><label>Paste JazzCash / Easypaisa / Bank SMS</label><textarea id="sms-raw" class="input" rows="5" placeholder="e.g. Rs 5,000 sent to Muhammad Ali 03001234567 via JazzCash. TID: 0845123987"></textarea></div>
                    <button class="btn btn-primary btn-lg" id="sms-parse-go">Auto-Fill Fields</button>
                `);
                document.getElementById('sms-parse-go').onclick = () => {
                    const parsed = parsePakistaniReceiptText(document.getElementById('sms-raw').value);
                    closeModal();
                    renderTypeReceipt(parsed);
                    toast('Fields auto-filled');
                };
            };
        }

        document.getElementById('tr-save-print').onclick = async () => {
            const amount = Number(document.getElementById('tr-amt').value) || 0;
            if (amount <= 0) return toast('Enter valid amount');
            try {
                const res = await api('save_bank_receipt', {
                    method: 'POST',
                    body: {
                        bank_name: document.getElementById('tr-bank').value,
                        tx_type: document.getElementById('tr-type').value,
                        party_name: document.getElementById('tr-party').value,
                        account_number: document.getElementById('tr-acc').value,
                        amount,
                        fee: document.getElementById('tr-fee').value,
                        tid: document.getElementById('tr-tid').value,
                        wallet_id: document.getElementById('tr-wallet').value || null,
                    }
                });
                setRoute('home', null);
                showBankReceiptPrintModal(res.bank_receipt);
            } catch (err) {
                toast(err.message);
            }
        };
    }

    // ==================== MORE & SETTINGS ====================
    function renderMore() {
        const s = state.settings;
        const printerLabel = s.printer_name ? `${s.printer_name} (${s.printer_mac})` : 'Not paired (Browser / System Print)';
        const pinOn = Number(s.pin_enabled) === 1;
        $view.innerHTML = `
            <div class="card-box">
                <div style="font-weight:800;margin-bottom:10px">Quick Management</div>
                <div class="bank-btn-grid-2" style="margin-top:0">
                    <button class="btn btn-soft" id="more-products">Products &amp; Categories</button>
                    <button class="btn btn-soft" id="more-accounts">Accounts &amp; Wallets</button>
                </div>
            </div>

            <div class="card-box">
                <div style="font-weight:800;margin-bottom:6px">Security PIN Lock</div>
                <div style="font-size:13px;color:var(--text-muted);margin-bottom:10px">
                    Status: <strong>${pinOn ? 'Enabled' : 'Disabled'}</strong>${s.is_default_pin ? ' (Using default PIN 1234)' : ''}
                </div>
                <div class="bank-btn-grid-2" style="margin-top:0">
                    <button class="btn btn-primary" id="btn-set-pin">Set / Change PIN</button>
                    <button class="btn btn-outline" id="btn-toggle-pin">${pinOn ? 'Disable PIN' : 'Enable PIN'}</button>
                </div>
                ${pinOn ? `<button class="btn btn-soft btn-lg" id="btn-lock-now" style="margin-top:8px">Lock App Now</button>` : ''}
                ${canUseBiometric() ? `
                    <label style="display:flex;align-items:center;justify-content:space-between;margin-top:10px;padding-top:10px;border-top:1px solid var(--border);font-size:13px;font-weight:600">
                        <span>Fingerprint Unlock</span>
                        <input type="checkbox" id="chk-bio-enabled" ${s.biometric_enabled === undefined || Number(s.biometric_enabled) === 1 ? 'checked' : ''} style="width:18px;height:18px">
                    </label>
                ` : ''}
            </div>

            <div class="card-box">
                <div style="font-weight:800;margin-bottom:10px">Shop Profile &amp; Receipt Header</div>
                <div class="field"><label>Shop Name</label><input id="st-name" class="input" value="${esc(s.shop_name)}"></div>
                <div class="field"><label>Address</label><input id="st-addr" class="input" value="${esc(s.address)}"></div>
                <div class="field"><label>Phone</label><input id="st-phone" class="input" value="${esc(s.phone)}"></div>
                <div class="field"><label>Receipt Footer</label><input id="st-foot" class="input" value="${esc(s.receipt_footer)}"></div>
                <div class="field"><label>Next Bill #</label><input id="st-bill" type="number" class="input" value="${esc(s.next_bill_number)}"></div>
                <button class="btn btn-primary btn-lg" id="st-save">Save Shop Settings</button>
            </div>

            <div class="card-box">
                <div style="font-weight:800;margin-bottom:6px">58mm Bluetooth Thermal Printer</div>
                <div style="font-size:13px;color:var(--text-muted);margin-bottom:10px">${esc(printerLabel)}</div>
                <div class="bank-btn-grid-2" style="margin-top:0">
                    <button class="btn btn-soft" id="btn-pair-bt">Select Printer</button>
                    <button class="btn btn-outline" id="btn-test-print">Test Print</button>
                </div>
            </div>

            <div class="card-box">
                <div style="font-weight:800;margin-bottom:6px">Local PC USB Thermal Printer (Windows Share)</div>
                <div style="font-size:13px;color:var(--text-muted);margin-bottom:10px">
                    Printer connected to PC via USB (no Wi-Fi). Share printer in Windows (e.g. <strong>POS58</strong>) and enter its Share Name below.
                </div>
                <div class="field">
                    <label>Windows Printer Share Name</label>
                    <input id="st-local-printer" class="input" placeholder="e.g. POS58" value="${esc(s.local_printer_share || '')}">
                </div>
                <div class="field">
                    <label>PC IP / Server URL (Optional, for Android App)</label>
                    <input id="st-local-print-url" class="input" placeholder="e.g. 192.168.1.10" value="${esc(s.local_print_url || '')}">
                </div>
                <div class="bank-btn-grid-2" style="margin-top:0">
                    <button class="btn btn-primary" id="btn-save-local-printer">Save Share Name</button>
                    <button class="btn btn-outline" id="btn-test-local-print">Test PC Print</button>
                </div>
            </div>

            <div class="card-box">
                <div style="font-weight:800;margin-bottom:6px">Data &amp; Backup (Uninstall-Safe)</div>
                <div id="auto-backup-status" style="font-size:13px;color:var(--text-muted);margin-bottom:10px"></div>
                <button class="btn btn-soft btn-lg hidden" id="btn-enable-autobackup" style="margin-bottom:8px">Enable Auto-Backup (Survives Uninstall)</button>
                <div class="bank-btn-grid-2" style="margin-top:0">
                    <button class="btn btn-outline" id="btn-backup-db">Download Backup (.db)</button>
                    <button class="btn btn-primary" id="btn-restore-db">Restore Backup (.db)</button>
                </div>
                <input type="file" id="restore-db-input" accept=".db,application/octet-stream,*/*" class="sr-file-input">
            </div>
        `;

        document.getElementById('more-products').onclick = () => setRoute('more', 'products');
        document.getElementById('more-accounts').onclick = () => setRoute('wallets', null);

        document.getElementById('btn-set-pin').onclick = () => {
            const needCurrent = !s.is_default_pin;
            openModal('Set / Change Security PIN', `
                ${needCurrent ? `<div class="field"><label>Current PIN</label><input id="pin-cur" type="password" inputmode="numeric" maxlength="6" class="input" placeholder="Enter current PIN"></div>` : ''}
                <div class="field"><label>New PIN (4 to 6 digits)</label><input id="pin-new" type="password" inputmode="numeric" maxlength="6" class="input" placeholder="e.g. 2580"></div>
                <div class="field"><label>Confirm New PIN</label><input id="pin-conf" type="password" inputmode="numeric" maxlength="6" class="input" placeholder="Re-enter new PIN"></div>
                <button class="btn btn-primary btn-lg" id="pin-save-btn">Save PIN</button>
            `);
            document.getElementById('pin-save-btn').onclick = async () => {
                const cur = needCurrent ? document.getElementById('pin-cur').value.trim() : '';
                const np = document.getElementById('pin-new').value.trim();
                const cp = document.getElementById('pin-conf').value.trim();
                if (!/^\d{4,6}$/.test(np)) return toast('PIN must be 4 to 6 digits');
                if (np !== cp) return toast('PINs do not match');
                try {
                    await api('update_pin', { method: 'POST', body: { current_pin: cur, new_pin: np } });
                    closeModal();
                    renderMore();
                    toast('Security PIN updated');
                } catch (err) {
                    toast(err.message);
                }
            };
        };

        document.getElementById('btn-toggle-pin').onclick = async () => {
            await api('update_pin', { method: 'POST', body: { pin_enabled: pinOn ? 0 : 1 } });
            renderMore();
            toast(pinOn ? 'PIN Lock disabled' : 'PIN Lock enabled');
        };

        const lockBtn = document.getElementById('btn-lock-now');
        if (lockBtn) {
            lockBtn.onclick = () => {
                state.pinUnlocked = false;
                showPinLockScreen(false);
            };
        }

        const bioChk = document.getElementById('chk-bio-enabled');
        if (bioChk) {
            bioChk.onchange = async () => {
                await api('update_settings', { method: 'POST', body: { biometric_enabled: bioChk.checked ? 1 : 0 } });
                toast(bioChk.checked ? 'Fingerprint unlock enabled' : 'Fingerprint unlock disabled');
            };
        }

        document.getElementById('st-save').onclick = async () => {
            await api('update_settings', {
                method: 'POST',
                body: {
                    shop_name: document.getElementById('st-name').value,
                    address: document.getElementById('st-addr').value,
                    phone: document.getElementById('st-phone').value,
                    receipt_footer: document.getElementById('st-foot').value,
                    next_bill_number: document.getElementById('st-bill').value,
                }
            });
            toast('Settings saved');
            renderMore();
        };

        document.getElementById('btn-pair-bt').onclick = () => {
            if (window.RaseedAndroid && typeof window.RaseedAndroid.getPairedPrinters === 'function') {
                const list = JSON.parse(window.RaseedAndroid.getPairedPrinters() || '[]');
                if (!list.length) return toast('No paired Bluetooth printers found. Pair in Android Bluetooth settings first.');
                const rows = list.map(p => `
                    <div class="list-card" data-mac="${esc(p.mac)}" data-pname="${esc(p.name)}">
                        <div><div class="list-title">${esc(p.name)}</div><div class="list-sub">${esc(p.mac)}</div></div>
                        <span class="amt-green">Select</span>
                    </div>
                `).join('');
                openModal('Select Paired 58mm Printer', `<div class="list-stack">${rows}</div>`);
                $modalSheet.querySelectorAll('[data-mac]').forEach(el => {
                    el.onclick = async () => {
                        await api('update_settings', { method: 'POST', body: { printer_mac: el.dataset.mac, printer_name: el.dataset.pname } });
                        closeModal(); renderMore(); toast('Printer selected: ' + el.dataset.pname);
                    };
                });
            } else {
                toast('In web browser mode, use System / Browser Print (58mm).');
            }
        };

        document.getElementById('btn-test-print').onclick = () => {
            showBillPrintModal({
                bill_number: state.settings.next_bill_number || 1,
                created_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
                total_amount: 100,
                paid_amount: 100,
                udhaar_amount: 0,
                items: [{ name: 'Test Print Item', qty: 1, line_total: 100 }],
            }, false);
        };

        document.getElementById('btn-save-local-printer').onclick = async () => {
            const share = document.getElementById('st-local-printer').value.trim();
            const pcUrl = document.getElementById('st-local-print-url').value.trim();
            await api('update_settings', { method: 'POST', body: { local_printer_share: share, local_print_url: pcUrl } });
            toast(share ? 'PC printer saved: ' + share : 'PC printer cleared');
            renderMore();
        };

        document.getElementById('btn-test-local-print').onclick = async () => {
            const share = document.getElementById('st-local-printer').value.trim();
            const pcUrl = document.getElementById('st-local-print-url').value.trim();
            if (!share) return toast('Enter Windows Printer Share Name first (e.g. POS58)');
            await api('update_settings', { method: 'POST', body: { local_printer_share: share, local_print_url: pcUrl } });
            const testBill = {
                bill_number: state.settings.next_bill_number || 1,
                created_at: new Date().toISOString().slice(0, 19).replace('T', ' '),
                total_amount: 100,
                paid_amount: 100,
                udhaar_amount: 0,
                items: [{ name: 'Test PC USB Print', qty: 1, line_total: 100 }],
            };
            await sendToLocalPrinter(EscPosBuilder.buildBill(testBill, state.settings));
        };

        const abStatusEl = document.getElementById('auto-backup-status');
        const abEnableBtn = document.getElementById('btn-enable-autobackup');
        if (window.RaseedAndroid && typeof window.RaseedAndroid.hasAutoBackupPermission === 'function') {
            const hasPerm = window.RaseedAndroid.hasAutoBackupPermission();
            if (hasPerm) {
                abStatusEl.innerHTML = 'Auto-Backup: <strong style="color:var(--green-primary)">Active</strong> (Documents/RaseedKhata/raseed_khata_auto.db)';
                window.RaseedAndroid.syncAutoBackup();
            } else {
                abStatusEl.innerHTML = 'Auto-Backup: <strong style="color:var(--maroon)">Permission Needed</strong> — enable so your database survives app uninstall.';
                abEnableBtn.classList.remove('hidden');
                abEnableBtn.onclick = () => {
                    window.RaseedAndroid.requestAutoBackupPermission();
                };
            }
        } else {
            abStatusEl.textContent = 'Export or restore your SQLite database file anytime.';
        }

        document.getElementById('btn-backup-db').onclick = () => {
            if (window.RaseedAndroid && typeof window.RaseedAndroid.exportSqliteBackup === 'function') {
                window.RaseedAndroid.exportSqliteBackup();
            } else {
                window.location.href = 'api.php?action=backup_db';
            }
        };

        const restoreInput = document.getElementById('restore-db-input');
        document.getElementById('btn-restore-db').onclick = () => restoreInput.click();
        restoreInput.onchange = async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            try {
                const fd = new FormData();
                fd.append('file', file);
                const res = await fetch('api.php?action=restore_db', { method: 'POST', body: fd });
                const data = await res.json();
                if (!data.ok) throw new Error(data.error || 'Restore failed');
                toast('Database restored! Reloading...');
                setTimeout(() => window.location.reload(), 900);
            } catch (err) {
                toast(err.message);
            } finally {
                e.target.value = '';
            }
        };
    }

    // ==================== PRINTING & MODALS ====================
    async function openBillPreviewById(id) {
        try {
            const res = await api('get_bill', { query: 'id=' + id });
            showBillPrintModal(res.bill, false);
        } catch (err) {
            toast(err.message);
        }
    }

    async function openBankReceiptPreviewById(id) {
        try {
            const res = await api('get_bank_receipt', { query: 'id=' + id });
            showBankReceiptPrintModal(res.bank_receipt);
        } catch (err) {
            toast(err.message);
        }
    }

    function showBillPrintModal(bill, autoPrint = false) {
        const s = state.settings;
        const itemsHtml = (bill.items || []).map(it => `
            <div class="tp-row">
                <span>${esc(it.qty > 1 ? `${it.name} x${it.qty}` : it.name)}</span>
                <span>${rs(it.line_total ?? it.price)}</span>
            </div>
        `).join('');

        const receiptHtml = `
            <div class="thermal-paper">
                <div class="tp-center tp-shop">${esc(s.shop_name)}</div>
                ${s.address ? `<div class="tp-center">${esc(s.address)}</div>` : ''}
                ${s.phone ? `<div class="tp-center">${esc(s.phone)}</div>` : ''}
                <div class="tp-sep-double"></div>
                <div class="tp-row"><span>Bill #${bill.bill_number}</span><span>${esc(EscPosBuilder.formatDateTime(bill.created_at))}</span></div>
                <div class="tp-sep"></div>
                ${itemsHtml}
                <div class="tp-sep"></div>
                <div class="tp-row tp-total"><span>TOTAL</span><span>${rs(bill.total_amount)}</span></div>
                ${Number(bill.udhaar_amount) > 0 ? `
                    <div class="tp-row"><span>Paid Now</span><span>${rs(bill.paid_amount)}</span></div>
                    <div class="tp-row"><span>Udhaar</span><span>${rs(bill.udhaar_amount)}</span></div>
                ` : ''}
                <div class="tp-sep-double"></div>
                ${s.receipt_footer ? `<div class="tp-center">${esc(s.receipt_footer)}</div>` : ''}
            </div>
        `;

        openPrintModal(`Bill #${bill.bill_number}`, receiptHtml, () => EscPosBuilder.buildBill(bill, s));
        if (autoPrint && s.printer_mac && window.RaseedAndroid && window.RaseedAndroid.printEscPos) {
            const b64 = EscPosBuilder.buildBill(bill, s);
            window.RaseedAndroid.printEscPos(s.printer_mac, b64);
            toast('Sent to ' + (s.printer_name || 'Thermal Printer'));
        } else if (autoPrint && s.local_printer_share) {
            sendToLocalPrinter(EscPosBuilder.buildBill(bill, s));
        }
    }

    function showBankReceiptPrintModal(rec) {
        const s = state.settings;
        const receiptHtml = `
            <div class="thermal-paper">
                <div class="tp-center tp-shop">${esc(s.shop_name)}</div>
                ${s.phone ? `<div class="tp-center">${esc(s.phone)}</div>` : ''}
                <div class="tp-sep-double"></div>
                <div class="tp-center"><strong>${esc(rec.bank_name)} · ${esc(rec.tx_type)}</strong></div>
                <div class="tp-sep"></div>
                <div class="tp-row"><span>Date</span><span>${esc(EscPosBuilder.formatDateTime(rec.created_at))}</span></div>
                ${rec.party_name ? `<div class="tp-row"><span>Name</span><span>${esc(rec.party_name)}</span></div>` : ''}
                ${rec.account_number ? `<div class="tp-row"><span>Account</span><span>${esc(rec.account_number)}</span></div>` : ''}
                ${rec.tid ? `<div class="tp-row"><span>TID</span><span>${esc(rec.tid)}</span></div>` : ''}
                ${Number(rec.fee) > 0 ? `<div class="tp-row"><span>Fee</span><span>${rs(rec.fee)}</span></div>` : ''}
                <div class="tp-sep"></div>
                <div class="tp-row tp-total"><span>AMOUNT</span><span>${rs(rec.amount)}</span></div>
                <div class="tp-sep-double"></div>
                ${s.receipt_footer ? `<div class="tp-center">${esc(s.receipt_footer)}</div>` : ''}
            </div>
        `;
        openPrintModal('Bank Receipt', receiptHtml, () => EscPosBuilder.buildBankReceipt(rec, s));
    }

    function buildShopHeaderHtml() {
        const s = state.settings;
        return `
            <div class="tp-center tp-shop">${esc(s.shop_name || 'Raseed Khata')}</div>
            ${s.address ? `<div class="tp-center">${esc(s.address)}</div>` : ''}
            ${s.phone ? `<div class="tp-center">${esc(s.phone)}</div>` : ''}
            <div class="tp-sep-double"></div>
        `;
    }

    function buildShopFooterHtml() {
        const s = state.settings;
        return `
            <div class="tp-sep-double"></div>
            ${s.receipt_footer ? `<div class="tp-center">${esc(s.receipt_footer)}</div>` : ''}
        `;
    }

    function resolveLocalApiUrl(action) {
        let raw = (state.settings.local_print_url || '').trim();
        if (!raw) return 'api.php?action=' + action;
        if (!/^https?:\/\//i.test(raw)) raw = 'http://' + raw;
        raw = raw.replace(/\/+$/, '');
        if (/api\.php$/i.test(raw)) return raw + '?action=' + action;
        if (/\/RaseedKhata$/i.test(raw)) return raw + '/api.php?action=' + action;
        return raw + '/RaseedKhata/api.php?action=' + action;
    }

    async function sendToLocalPrinter(escPosB64) {
        try {
            const endpoint = resolveLocalApiUrl('print_local');
            const r = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    escpos_base64: escPosB64,
                    local_printer_share: state.settings.local_printer_share || '',
                }),
            });
            const res = await r.json();
            if (!r.ok || res.ok === false) throw new Error(res.error || 'PC Print failed');
            toast('Printed on PC (' + (res.printer || state.settings.local_printer_share) + ')');
            return true;
        } catch (err) {
            toast(err.message || 'PC Print failed');
            return false;
        }
    }

    function blobToBase64(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
                const res = String(reader.result || '');
                const idx = res.indexOf(',');
                resolve(idx >= 0 ? res.slice(idx + 1) : res);
            };
            reader.onerror = () => reject(new Error('Failed to read file'));
            reader.readAsDataURL(blob);
        });
    }

    async function sendPdfToLocalPrinter(fileOrUrl) {
        try {
            let b64;
            if (typeof fileOrUrl === 'string') {
                const resp = await fetch(fileOrUrl);
                const blob = await resp.blob();
                b64 = await blobToBase64(blob);
            } else {
                b64 = await blobToBase64(fileOrUrl);
            }
            const endpoint = resolveLocalApiUrl('print_local_pdf');
            const r = await fetch(endpoint, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    pdf_base64: b64,
                    header_escpos_base64: EscPosBuilder.buildHeaderOnly(state.settings),
                    local_printer_share: state.settings.local_printer_share || '',
                }),
            });
            const res = await r.json();
            if (!r.ok || res.ok === false) throw new Error(res.error || 'PC PDF Print failed');
            toast('PDF sent to PC (' + (res.printer || state.settings.local_printer_share) + ')');
            return true;
        } catch (err) {
            toast(err.message || 'PC PDF Print failed');
            return false;
        }
    }

    function printThermalImageWithHeader(imgUrl) {
        const html = `<div class="thermal-paper">${buildShopHeaderHtml()}<img src="${esc(imgUrl)}" style="width:100%;filter:grayscale(1) contrast(1.4)">${buildShopFooterHtml()}</div>`;
        $printArea.innerHTML = html;
        if (window.RaseedAndroid && window.RaseedAndroid.printWebView) {
            window.RaseedAndroid.printWebView();
        } else {
            window.print();
        }
    }

    function openPrintModal(title, receiptHtml, escPosFn, printOnlyHtml = null) {
        const printable = printOnlyHtml || receiptHtml;
        const hasLocalPrinter = Boolean(state.settings.local_printer_share);
        openModal(title, `
            ${receiptHtml}
            <div class="bank-btn-grid-2" style="margin-top:0">
                <button class="btn btn-primary" id="mp-bt-print">${hasLocalPrinter && !(window.RaseedAndroid && window.RaseedAndroid.printEscPos) ? 'PC USB Print' : 'Bluetooth Print'}</button>
                <button class="btn btn-outline" id="mp-sys-print">System / PDF Print</button>
            </div>
            ${hasLocalPrinter && window.RaseedAndroid && window.RaseedAndroid.printEscPos ? `<button class="btn btn-soft btn-lg" id="mp-local-print" style="margin-top:8px">PC USB Print (${esc(state.settings.local_printer_share)})</button>` : ''}
        `);

        document.getElementById('mp-bt-print').onclick = () => {
            if (window.RaseedAndroid && window.RaseedAndroid.printEscPos) {
                if (!state.settings.printer_mac) {
                    closeModal();
                    setRoute('more', null);
                    return toast('Please select your 58mm Bluetooth printer in More');
                }
                const ok = window.RaseedAndroid.printEscPos(state.settings.printer_mac, escPosFn());
                toast(ok ? 'Printed to ' + state.settings.printer_name : 'Printer connection failed');
            } else if (hasLocalPrinter) {
                sendToLocalPrinter(escPosFn());
            } else {
                $printArea.innerHTML = printable;
                window.print();
            }
        };

        const localBtn = document.getElementById('mp-local-print');
        if (localBtn) {
            localBtn.onclick = () => sendToLocalPrinter(escPosFn());
        }

        document.getElementById('mp-sys-print').onclick = () => {
            $printArea.innerHTML = printable;
            if (window.RaseedAndroid && window.RaseedAndroid.printWebView) {
                window.RaseedAndroid.printWebView();
            } else {
                window.print();
            }
        };
    }

    // File pickers for Pick a receipt picture / Print a picture / Print a PDF
    function openPicturePrintModal(title, imgUrl, extraAction = null) {
        const hasLocal = Boolean(state.settings.local_printer_share);
        const hasBt = Boolean(window.RaseedAndroid && window.RaseedAndroid.printEscPos && state.settings.printer_mac);
        const previewHtml = `<div class="thermal-paper">${buildShopHeaderHtml()}<img src="${esc(imgUrl)}" style="width:100%;filter:grayscale(1) contrast(1.35)">${buildShopFooterHtml()}</div>`;

        openModal(title, `
            ${previewHtml}
            <div class="bank-btn-grid-2" style="margin-top:0">
                ${hasLocal
                    ? `<button class="btn btn-primary" id="pic-local-print">PC USB Print</button>`
                    : (hasBt ? `<button class="btn btn-primary" id="pic-bt-print">Bluetooth Print</button>` : `<button class="btn btn-primary" id="pic-sys-print">Print Picture</button>`)
                }
                <button class="btn btn-outline" id="pic-sys-print-2">System / PDF Print</button>
            </div>
            ${hasLocal && hasBt ? `<button class="btn btn-soft btn-lg" id="pic-bt-print" style="margin-top:8px">Bluetooth Print</button>` : ''}
            ${extraAction ? `<button class="btn btn-soft btn-lg" id="pic-extra-btn" style="margin-top:8px">${esc(extraAction.label)}</button>` : ''}
        `);

        const localBtn = document.getElementById('pic-local-print');
        if (localBtn) {
            localBtn.onclick = async () => {
                localBtn.disabled = true;
                try {
                    const b64 = await EscPosBuilder.buildImageWithHeader(imgUrl, state.settings);
                    await sendToLocalPrinter(b64);
                } catch (err) {
                    toast(err.message || 'Failed to print image');
                } finally {
                    localBtn.disabled = false;
                }
            };
        }

        const btBtn = document.getElementById('pic-bt-print');
        if (btBtn) {
            btBtn.onclick = async () => {
                btBtn.disabled = true;
                try {
                    const b64 = await EscPosBuilder.buildImageWithHeader(imgUrl, state.settings);
                    const ok = window.RaseedAndroid.printEscPos(state.settings.printer_mac, b64);
                    toast(ok ? 'Printed to ' + state.settings.printer_name : 'Printer connection failed');
                } catch (err) {
                    toast(err.message || 'Bluetooth print failed');
                } finally {
                    btBtn.disabled = false;
                }
            };
        }

        const sys1 = document.getElementById('pic-sys-print');
        if (sys1) sys1.onclick = () => { closeModal(); printThermalImageWithHeader(imgUrl); };
        const sys2 = document.getElementById('pic-sys-print-2');
        if (sys2) sys2.onclick = () => { closeModal(); printThermalImageWithHeader(imgUrl); };

        if (extraAction) {
            document.getElementById('pic-extra-btn').onclick = extraAction.onClick;
        }
    }

    function openPdfPrintModal(title, fileName, fileSizeBytes, fileOrUrl) {
        const hasLocal = Boolean(state.settings.local_printer_share);
        const sizeKb = fileSizeBytes ? Math.max(1, Math.round(fileSizeBytes / 1024)) + ' KB' : '';
        openModal(title, `
            <div class="thermal-paper" style="margin-bottom:12px">
                ${buildShopHeaderHtml()}
                <div style="text-align:center;padding:10px 4px">
                    <div style="font-weight:800;font-size:14px">PDF Document</div>
                    <div style="font-size:12px;word-break:break-all;margin-top:4px">${esc(fileName || 'Document.pdf')}</div>
                    ${sizeKb ? `<div style="font-size:11px;color:#666;margin-top:2px">${esc(sizeKb)}</div>` : ''}
                </div>
                ${buildShopFooterHtml()}
            </div>
            <div class="bank-btn-grid-2" style="margin-top:0">
                ${hasLocal
                    ? `<button class="btn btn-primary" id="pdf-local-go">PC USB Print</button>`
                    : `<button class="btn btn-primary" id="pdf-go">System / PDF Print</button>`
                }
                <button class="btn btn-outline" id="pdf-sys-go">System / PDF Print</button>
            </div>
        `);

        const localBtn = document.getElementById('pdf-local-go');
        if (localBtn) {
            localBtn.onclick = async () => {
                localBtn.disabled = true;
                await sendPdfToLocalPrinter(fileOrUrl);
                localBtn.disabled = false;
            };
        }

        const sysHandler = () => {
            $printArea.innerHTML = `<div class="thermal-paper">${buildShopHeaderHtml()}<div class="tp-center">PDF: ${esc(fileName || 'Document.pdf')}</div>${buildShopFooterHtml()}</div>`;
            closeModal();
            if (window.RaseedAndroid && window.RaseedAndroid.printWebView) window.RaseedAndroid.printWebView();
            else window.print();
        };
        const sys1 = document.getElementById('pdf-go');
        if (sys1) sys1.onclick = sysHandler;
        const sys2 = document.getElementById('pdf-sys-go');
        if (sys2) sys2.onclick = sysHandler;
    }

    document.getElementById('hidden-receipt-img-input').addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const url = URL.createObjectURL(file);
        toast('Scanning receipt...');
        const ocrText = await runOcrOnFile(file);
        const parsed = ocrText ? parsePakistaniReceiptText(ocrText) : { bank_name: 'JazzCash / Bank' };
        openPicturePrintModal('Receipt Picture Loaded', url, {
            label: ocrText ? 'Auto-Fill Details & Print' : 'Fill Details & Print',
            onClick: () => {
                closeModal();
                renderTypeReceipt(parsed);
                state.subview = 'type_receipt';
                updateTopBar();
                if (ocrText) toast('Receipt details extracted!');
            }
        });
        e.target.value = '';
    });

    document.getElementById('hidden-picture-input').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        const url = URL.createObjectURL(file);
        openPicturePrintModal('Print Picture', url);
        e.target.value = '';
    });

    document.getElementById('hidden-pdf-input').addEventListener('change', (e) => {
        const file = e.target.files[0];
        if (!file) return;
        openPdfPrintModal('Print PDF', file.name, file.size, file);
        e.target.value = '';
    });

    // ==================== PRODUCTS & CATEGORIES MANAGER ====================
    function openProductModal(item = null, onDone = null) {
        const cats = state.categories.map(c => c.name);
        if (!cats.includes('General')) cats.push('General');
        const currentCat = item ? (item.category || 'General') : (state.selectedCategory !== 'All' ? state.selectedCategory : 'General');
        const catOpts = cats.map(c => `<option value="${esc(c)}" ${c === currentCat ? 'selected' : ''}>${esc(c)}</option>`).join('');

        openModal(item ? 'Edit Product' : 'Add New Product', `
            <div class="field"><label>Product Name</label><input id="np-name" class="input" value="${esc(item ? item.name : '')}" placeholder="e.g. Earphones"></div>
            <div class="field"><label>Default Price (Rs)</label><input id="np-price" type="number" class="input" value="${item ? Math.round(item.default_price) : ''}" placeholder="350" min="0"></div>
            <div class="field"><label>Category</label><select id="np-cat" class="input">${catOpts}<option value="__new__">+ New Category...</option></select></div>
            <div class="field hidden" id="np-newcat-wrap"><label>New Category Name</label><input id="np-newcat" class="input" placeholder="e.g. Batteries"></div>
            <button class="btn btn-primary btn-lg" id="np-save">${item ? 'Update Product' : 'Save Product'}</button>
        `);

        const catSel = document.getElementById('np-cat');
        const newCatWrap = document.getElementById('np-newcat-wrap');
        catSel.onchange = () => {
            newCatWrap.classList.toggle('hidden', catSel.value !== '__new__');
        };

        document.getElementById('np-save').onclick = async () => {
            const name = document.getElementById('np-name').value.trim();
            const price = Number(document.getElementById('np-price').value) || 0;
            let category = catSel.value;
            if (category === '__new__') {
                category = document.getElementById('np-newcat').value.trim() || 'General';
            }
            if (!name) return toast('Enter product name');
            if (item) {
                await api('update_preset_item', { method: 'POST', body: { id: item.id, name, price, category } });
                toast('Product updated');
            } else {
                await api('add_preset_item', { method: 'POST', body: { name, price, category } });
                toast('Product added');
            }
            closeModal();
            if (onDone) onDone();
        };
    }

    function renderProductsManager(search = '') {
        const q = search.trim().toLowerCase();
        const filtered = state.preset_items.filter(p => {
            if (!q) return true;
            return p.name.toLowerCase().includes(q) || (p.category || 'General').toLowerCase().includes(q);
        });

        const catChips = state.categories.map(c => `
            <span class="pill-choice" style="display:inline-flex;align-items:center;gap:6px">
                ${esc(c.name)}
                ${c.name !== 'General' ? `<button type="button" class="del-cat-btn" data-cid="${c.id}" style="border:none;background:none;color:var(--red);font-weight:800;cursor:pointer;padding:0">&times;</button>` : ''}
            </span>
        `).join('');

        const rows = filtered.length ? filtered.map(p => `
            <div class="list-card" style="cursor:default">
                <div>
                    <div class="list-title">${esc(p.name)}</div>
                    <div class="list-sub">${esc(p.category || 'General')} · ${rs(p.default_price)}</div>
                </div>
                <div style="display:flex;gap:6px">
                    <button class="btn btn-soft edit-prod-btn" data-id="${p.id}" style="padding:6px 10px;font-size:12px">Edit</button>
                    <button class="btn btn-danger-soft del-prod-btn" data-id="${p.id}" style="padding:6px 10px;font-size:12px">Del</button>
                </div>
            </div>
        `).join('') : `<div class="card-box" style="text-align:center;color:var(--text-muted)">No products found.</div>`;

        $view.innerHTML = `
            <div class="card-box">
                <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
                    <strong>Categories</strong>
                    <button class="section-link" id="btn-add-cat">+ Add Category</button>
                </div>
                <div style="display:flex;flex-wrap:wrap;gap:6px">${catChips}</div>
            </div>
            <div class="qb-filter-bar" style="margin-bottom:12px">
                <div class="search-wrap">
                    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2">
                        <circle cx="11" cy="11" r="8"/><path d="M21 21l-4.35-4.35"/>
                    </svg>
                    <input type="text" id="pm-search" class="input" placeholder="Search products..." value="${esc(search)}">
                </div>
                <button class="btn btn-primary" id="pm-add-prod" style="padding:0 14px;white-space:nowrap;flex-shrink:0">+ Product</button>
            </div>
            <div class="list-stack">${rows}</div>
        `;

        const sEl = document.getElementById('pm-search');
        sEl.oninput = () => {
            const pos = sEl.selectionStart;
            renderProductsManager(sEl.value);
            const next = document.getElementById('pm-search');
            if (next) { next.focus(); next.setSelectionRange(pos, pos); }
        };

        document.getElementById('pm-add-prod').onclick = () => openProductModal(null, () => renderProductsManager(sEl.value));

        document.getElementById('btn-add-cat').onclick = () => {
            openModal('Add Category', `
                <div class="field"><label>Category Name</label><input id="nc-cat-name" class="input" placeholder="e.g. Memory Cards"></div>
                <button class="btn btn-primary btn-lg" id="nc-cat-save">Save Category</button>
            `);
            document.getElementById('nc-cat-save').onclick = async () => {
                const name = document.getElementById('nc-cat-name').value.trim();
                if (!name) return toast('Enter category name');
                await api('add_category', { method: 'POST', body: { name } });
                closeModal();
                renderProductsManager(sEl.value);
                toast('Category added');
            };
        };

        $view.querySelectorAll('.del-cat-btn').forEach(btn => {
            btn.onclick = async () => {
                await api('delete_category', { method: 'POST', body: { id: btn.dataset.cid } });
                renderProductsManager(sEl.value);
                toast('Category removed');
            };
        });

        $view.querySelectorAll('.edit-prod-btn').forEach(btn => {
            btn.onclick = () => {
                const item = state.preset_items.find(x => Number(x.id) === Number(btn.dataset.id));
                if (item) openProductModal(item, () => renderProductsManager(sEl.value));
            };
        });

        $view.querySelectorAll('.del-prod-btn').forEach(btn => {
            btn.onclick = async () => {
                await api('delete_preset_item', { method: 'POST', body: { id: btn.dataset.id } });
                renderProductsManager(sEl.value);
                toast('Product deleted');
            };
        });
    }

    // ==================== ACCOUNTS / WALLET LEDGER ====================
    function openAccountModal(wallet = null, onDone = null) {
        const types = [
            ['cash', 'Cash / Galla'],
            ['jazzcash', 'JazzCash'],
            ['easypaisa', 'Easypaisa'],
            ['bank', 'Bank Account'],
            ['wallet', 'Digital Wallet (SadaPay / NayaPay)'],
        ];
        const curType = wallet ? wallet.type : 'bank';
        const typeOpts = types.map(([v, l]) => `<option value="${v}" ${v === curType ? 'selected' : ''}>${l}</option>`).join('');

        openModal(wallet ? 'Edit Account / Wallet' : 'Add New Account / Wallet', `
            <div class="field"><label>Account Type</label><select id="nw-type" class="input">${typeOpts}</select></div>
            <div class="field"><label>Account / Wallet Name</label><input id="nw-name" class="input" value="${esc(wallet ? wallet.name : '')}" placeholder="e.g. Meezan Bank / JazzCash #2"></div>
            <div class="field"><label>Account / Mobile Number (Optional)</label><input id="nw-acc" class="input" value="${esc(wallet ? (wallet.account_number || '') : '')}" placeholder="e.g. 03001234567 / IBAN"></div>
            ${wallet ? '' : `<div class="field"><label>Opening Balance (Rs)</label><input id="nw-bal" type="number" class="input" value="0"></div>`}
            <div class="field"><label>Color</label><input id="nw-col" type="color" class="input" value="${esc(wallet ? wallet.color_hex : '#2563EB')}" style="height:44px"></div>
            <button class="btn btn-primary btn-lg" id="nw-save">${wallet ? 'Update Account' : 'Create Account'}</button>
        `);

        document.getElementById('nw-save').onclick = async () => {
            const name = document.getElementById('nw-name').value.trim();
            if (!name) return toast('Account name required');
            const payload = {
                name,
                type: document.getElementById('nw-type').value,
                account_number: document.getElementById('nw-acc').value.trim(),
                color_hex: document.getElementById('nw-col').value,
            };
            if (wallet) {
                payload.id = wallet.id;
                await api('update_wallet', { method: 'POST', body: payload });
                toast('Account updated');
            } else {
                payload.balance = document.getElementById('nw-bal').value;
                await api('add_wallet', { method: 'POST', body: payload });
                toast('Account created');
            }
            closeModal();
            if (onDone) onDone();
        };
    }

    function renderWalletLedger() {
        const w = state.activeWallet;
        if (!w) return setRoute('wallets', null);
        const rows = state.activeWalletEntries.length ? state.activeWalletEntries.map(e => `
            <div class="list-card" data-kind="${esc(e.kind)}" data-id="${e.id}">
                <div style="min-width:0">
                    <div class="list-title">${esc(e.title)}</div>
                    <div class="list-sub">${esc(e.subtitle)} · ${esc(e.created_at)}</div>
                </div>
                <div class="list-amt ${e.direction === 'in' ? 'amt-green' : 'amt-red'}">
                    ${e.direction === 'in' ? '+' : '-'}${rs(e.amount)}
                </div>
            </div>
        `).join('') : `<div class="card-box" style="text-align:center;color:var(--text-muted)">No transactions in this account yet.</div>`;

        $view.innerHTML = `
            <section class="hero-card" style="background:${esc(w.color_hex || '#134632')}">
                <div class="hero-label">${esc((w.type || 'Account').toUpperCase())}${w.account_number ? ' · ' + esc(w.account_number) : ''}</div>
                <div class="hero-amount">${rs(w.balance)}</div>
                <div style="margin-top:10px">
                    <button class="btn btn-soft" id="wl-edit-acc" style="padding:7px 14px;font-size:12px">Edit Account Info</button>
                </div>
            </section>
            <div class="section-head"><span class="section-title">Account Ledger (Tap any row for Voucher)</span></div>
            <div class="list-stack">${rows}</div>
        `;

        document.getElementById('wl-edit-acc').onclick = () => {
            openAccountModal(w, async () => {
                const res = await api('wallet_ledger', { query: 'id=' + w.id });
                state.activeWallet = res.wallet;
                state.activeWalletEntries = res.entries;
                renderWalletLedger();
            });
        };

        $view.querySelectorAll('.list-card[data-kind]').forEach(card => {
            card.onclick = () => openVoucher(card.dataset.kind, card.dataset.id);
        });
    }

    // ==================== VOUCHER VIEWER & PRINTING ====================
    async function openVoucher(kind, id) {
        try {
            const res = await api('get_voucher', { query: `kind=${encodeURIComponent(kind)}&id=${encodeURIComponent(id)}` });
            const v = res.voucher;
            const s = state.settings;

            if (kind === 'bill') {
                return showBillPrintModal(v, false);
            }
            if (kind === 'bank') {
                return showBankReceiptPrintModal(v);
            }

            if (kind === 'wallet') {
                const typeLabel = v.type === 'in' ? 'Cash In Voucher' : (v.type === 'out' ? 'Cash Out / Expense Voucher' : 'Account Transfer Voucher');
                const isOut = v.type === 'out';
                const detailHtml = `
                    <div class="voucher-box">
                        <div class="voucher-head">
                            <div>
                                <span class="voucher-badge ${isOut ? 'red' : ''}">${esc(typeLabel)}</span>
                                <div style="font-size:12px;color:var(--text-muted);margin-top:4px">Voucher #W-${v.id}</div>
                            </div>
                            <div class="voucher-amt-big ${isOut ? 'red' : ''}">${rs(v.amount)}</div>
                        </div>
                        <div class="voucher-row"><span>Date &amp; Time</span><strong>${esc(EscPosBuilder.formatDateTime(v.created_at))}</strong></div>
                        ${v.from_wallet_name ? `<div class="voucher-row"><span>From Account</span><strong>${esc(v.from_wallet_name)}${v.from_account_number ? ' (' + esc(v.from_account_number) + ')' : ''}</strong></div>` : ''}
                        ${v.to_wallet_name ? `<div class="voucher-row"><span>To Account</span><strong>${esc(v.to_wallet_name)}${v.to_account_number ? ' (' + esc(v.to_account_number) + ')' : ''}</strong></div>` : ''}
                        ${v.note ? `<div class="voucher-row"><span>Note / Details</span><strong>${esc(v.note)}</strong></div>` : ''}
                    </div>
                `;
                const printHtml = `
                    <div class="thermal-paper">
                        <div class="tp-center tp-shop">${esc(s.shop_name)}</div>
                        <div class="tp-center">PAYMENT VOUCHER #W-${v.id}</div>
                        <div class="tp-sep-double"></div>
                        <div class="tp-row"><span>Date</span><span>${esc(EscPosBuilder.formatDateTime(v.created_at))}</span></div>
                        <div class="tp-row"><span>Type</span><span>${esc(String(v.type || '').toUpperCase())}</span></div>
                        ${v.from_wallet_name ? `<div class="tp-row"><span>From</span><span>${esc(v.from_wallet_name)}</span></div>` : ''}
                        ${v.to_wallet_name ? `<div class="tp-row"><span>To</span><span>${esc(v.to_wallet_name)}</span></div>` : ''}
                        ${v.note ? `<div class="tp-row"><span>Note</span><span>${esc(v.note)}</span></div>` : ''}
                        <div class="tp-sep"></div>
                        <div class="tp-row tp-total"><span>AMOUNT</span><span>${rs(v.amount)}</span></div>
                        <div class="tp-sep-double"></div>
                        ${s.receipt_footer ? `<div class="tp-center">${esc(s.receipt_footer)}</div>` : ''}
                    </div>
                `;
                return openPrintModal(`Voucher #W-${v.id}`, detailHtml + printHtml, () => EscPosBuilder.buildWalletVoucher(v, s), printHtml);
            }

            if (kind === 'udhaar') {
                const isGave = v.type === 'gave';
                const detailHtml = `
                    <div class="voucher-box">
                        <div class="voucher-head">
                            <div>
                                <span class="voucher-badge ${isGave ? 'red' : ''}">${isGave ? 'Udhaar Given Voucher' : 'Payment Received Voucher'}</span>
                                <div style="font-size:12px;color:var(--text-muted);margin-top:4px">Voucher #U-${v.id}</div>
                            </div>
                            <div class="voucher-amt-big ${isGave ? 'red' : ''}">${rs(v.amount)}</div>
                        </div>
                        <div class="voucher-row"><span>Date &amp; Time</span><strong>${esc(EscPosBuilder.formatDateTime(v.created_at))}</strong></div>
                        <div class="voucher-row"><span>Customer</span><strong>${esc(v.customer_name)}</strong></div>
                        ${v.customer_phone ? `<div class="voucher-row"><span>Phone</span><strong>${esc(v.customer_phone)}</strong></div>` : ''}
                        ${v.wallet_name ? `<div class="voucher-row"><span>Account / Wallet</span><strong>${esc(v.wallet_name)}</strong></div>` : ''}
                        <div class="voucher-row"><span>Current Net Balance</span><strong>${rs(v.customer_balance)}</strong></div>
                        ${v.note ? `<div class="voucher-row"><span>Note / Details</span><strong>${esc(v.note)}</strong></div>` : ''}
                    </div>
                `;
                const printHtml = `
                    <div class="thermal-paper">
                        <div class="tp-center tp-shop">${esc(s.shop_name)}</div>
                        <div class="tp-center">UDHAAR VOUCHER #U-${v.id}</div>
                        <div class="tp-sep-double"></div>
                        <div class="tp-row"><span>Date</span><span>${esc(EscPosBuilder.formatDateTime(v.created_at))}</span></div>
                        <div class="tp-row"><span>Customer</span><span>${esc(v.customer_name)}</span></div>
                        <div class="tp-row"><span>Type</span><span>${isGave ? 'Udhaar Given' : 'Payment Received'}</span></div>
                        ${v.wallet_name ? `<div class="tp-row"><span>Wallet</span><span>${esc(v.wallet_name)}</span></div>` : ''}
                        ${v.note ? `<div class="tp-row"><span>Note</span><span>${esc(v.note)}</span></div>` : ''}
                        <div class="tp-sep"></div>
                        <div class="tp-row tp-total"><span>AMOUNT</span><span>${rs(v.amount)}</span></div>
                        <div class="tp-row"><span>Net Balance</span><span>${rs(v.customer_balance)}</span></div>
                        <div class="tp-sep-double"></div>
                        ${s.receipt_footer ? `<div class="tp-center">${esc(s.receipt_footer)}</div>` : ''}
                    </div>
                `;
                return openPrintModal(`Voucher #U-${v.id}`, detailHtml + printHtml, () => EscPosBuilder.buildUdhaarVoucher(v, s), printHtml);
            }
        } catch (err) {
            toast(err.message);
        }
    }

    // ==================== PIN LOCK SCREEN ====================
    let enteredPin = '';
    function updatePinDots() {
        const dots = document.querySelectorAll('#pin-dots .pin-dot');
        dots.forEach((d, idx) => d.classList.toggle('filled', idx < enteredPin.length));
    }

    async function submitPinAttempt() {
        if (enteredPin.length < 4) return;
        try {
            const res = await api('verify_pin', { method: 'POST', body: { pin: enteredPin } });
            if (res.valid) {
                state.pinUnlocked = true;
                enteredPin = '';
                updatePinDots();
                try { window.RaseedAndroid?.resetBiometricFailCount?.(); } catch (_) {}
                document.getElementById('pin-error-msg').textContent = '';
                document.getElementById('pin-lock-screen').classList.add('hidden');
                if (window.__pendingSharedFile) {
                    const f = window.__pendingSharedFile;
                    window.__pendingSharedFile = null;
                    showSharedFileModal(f);
                }
            } else {
                enteredPin = '';
                updatePinDots();
                const dotsWrap = document.getElementById('pin-dots');
                dotsWrap.classList.remove('shake');
                void dotsWrap.offsetWidth;
                dotsWrap.classList.add('shake');
                document.getElementById('pin-error-msg').textContent = 'Incorrect PIN. Please try again.';
            }
        } catch (err) {
            toast(err.message);
        }
    }

    function canUseBiometric() {
        try {
            return Boolean(
                window.RaseedAndroid &&
                typeof window.RaseedAndroid.canUseBiometric === 'function' &&
                window.RaseedAndroid.canUseBiometric()
            );
        } catch (_) {
            return false;
        }
    }

    function getBioFailCount() {
        try {
            if (window.RaseedAndroid && typeof window.RaseedAndroid.getBiometricFailCount === 'function') {
                return Number(window.RaseedAndroid.getBiometricFailCount() || 0);
            }
        } catch (_) {}
        return 0;
    }

    function isBioEnabled() {
        const val = state.settings?.biometric_enabled;
        return (val === undefined || val === '' || Number(val) === 1) && canUseBiometric() && getBioFailCount() < 5;
    }

    function triggerBiometricUnlock() {
        if (getBioFailCount() >= 5) {
            const bioBtn = document.getElementById('pin-bio-btn');
            if (bioBtn) bioBtn.classList.add('hidden');
            toast('Fingerprint disabled after 5 failed tries. Use PIN.');
            return;
        }
        if (window.RaseedAndroid && typeof window.RaseedAndroid.promptBiometricUnlock === 'function') {
            window.RaseedAndroid.promptBiometricUnlock();
        }
    }

    window.onAndroidBiometricResult = function (ok, msg) {
        if (ok) {
            state.pinUnlocked = true;
            enteredPin = '';
            updatePinDots();
            document.getElementById('pin-error-msg').textContent = '';
            document.getElementById('pin-lock-screen').classList.add('hidden');
            if (window.__pendingSharedFile) {
                const f = window.__pendingSharedFile;
                window.__pendingSharedFile = null;
                showSharedFileModal(f);
            }
        } else {
            if (getBioFailCount() >= 5 || /5 failed|lockout|too many/i.test(msg || '')) {
                const bioBtn = document.getElementById('pin-bio-btn');
                if (bioBtn) bioBtn.classList.add('hidden');
                toast('Fingerprint disabled after 5 failed tries. Use PIN.');
            } else if (msg && !/use pin|cancel/i.test(msg)) {
                toast(msg);
            }
        }
    };

    function showPinLockScreen(autoPromptBio = false) {
        enteredPin = '';
        updatePinDots();
        document.getElementById('pin-error-msg').textContent = '';
        const hintEl = document.getElementById('pin-default-hint');
        if (hintEl) hintEl.classList.toggle('hidden', !state.settings.is_default_pin);
        const bioEnabled = isBioEnabled();
        const bioBtn = document.getElementById('pin-bio-btn');
        if (bioBtn) bioBtn.classList.toggle('hidden', !bioEnabled);
        document.getElementById('pin-lock-screen').classList.remove('hidden');
        if (autoPromptBio && bioEnabled) {
            triggerBiometricUnlock();
        } else if (getBioFailCount() >= 5 && canUseBiometric()) {
            toast('Fingerprint disabled after 5 failed tries. Use PIN.');
        }
    }

    const bioUnlockBtn = document.getElementById('pin-bio-btn');
    if (bioUnlockBtn) bioUnlockBtn.onclick = triggerBiometricUnlock;

    document.querySelectorAll('#pin-lock-screen .pin-key').forEach(btn => {
        btn.onclick = () => {
            const digit = btn.dataset.digit;
            const fn = btn.dataset.fn;
            document.getElementById('pin-error-msg').textContent = '';
            if (fn === 'clear') {
                enteredPin = '';
            } else if (fn === 'back') {
                enteredPin = enteredPin.slice(0, -1);
            } else if (digit !== undefined && enteredPin.length < 6) {
                enteredPin += digit;
            }
            updatePinDots();
            if (enteredPin.length === 4 && state.settings.is_default_pin) {
                submitPinAttempt();
            }
        };
    });
    document.getElementById('pin-unlock-btn').onclick = submitPinAttempt;

    // ==================== ANDROID GALLERY / PDF SHARE HANDLER ====================
    function showSharedFileModal(payload) {
        if (!payload || !payload.url) return;
        if (payload.isPdf) {
            const pdfName = payload.name || payload.url.split('/').pop() || 'Shared_Document.pdf';
            openPdfPrintModal('Shared PDF Ready to Print', pdfName, 0, payload.url);
            return;
        }

        const parsed = payload.ocrText ? parsePakistaniReceiptText(payload.ocrText) : { bank_name: 'JazzCash / Bank' };
        openPicturePrintModal('Shared Receipt Picture', payload.url, {
            label: payload.ocrText ? 'Auto-Fill & Save Receipt' : 'Save as Bank Receipt',
            onClick: () => {
                closeModal();
                renderTypeReceipt(parsed);
                state.subview = 'type_receipt';
                updateTopBar();
                if (payload.ocrText) toast('Receipt details extracted!');
            }
        });
    }

    window.handleAndroidSharedFile = function (payload) {
        if (Number(state.settings.pin_enabled) === 1 && !state.pinUnlocked) {
            window.__pendingSharedFile = payload;
            return;
        }
        showSharedFileModal(payload);
    };

    async function refreshCurrentPage() {
        await api('bootstrap');
        render();
    }

    function initPullToRefresh() {
        const shell = document.querySelector('.app-shell');
        const ptr = document.getElementById('ptr-indicator');
        const ptrText = document.getElementById('ptr-text');
        if (!shell || !ptr) return;

        let startY = 0;
        let pulling = false;
        let pullDist = 0;

        shell.addEventListener('touchstart', (e) => {
            if (window.scrollY > 2) return;
            const pinEl = document.getElementById('pin-lock-screen');
            if ((pinEl && !pinEl.classList.contains('hidden')) || !$modalOverlay.classList.contains('hidden')) return;
            startY = e.touches[0].clientY;
            pulling = true;
            pullDist = 0;
            ptr.classList.add('ptr-pulling');
        }, { passive: true });

        shell.addEventListener('touchmove', (e) => {
            if (!pulling) return;
            const dy = e.touches[0].clientY - startY;
            if (dy <= 0 || window.scrollY > 2) {
                pullDist = 0;
                ptr.style.height = '0px';
                ptr.style.opacity = '0';
                return;
            }
            pullDist = Math.min(90, dy * 0.5);
            ptr.style.height = pullDist + 'px';
            ptr.style.opacity = String(Math.min(1, pullDist / 50));
            const ready = pullDist >= 66;
            ptr.classList.toggle('ptr-ready', ready);
            if (ptrText) ptrText.textContent = ready ? 'Release to refresh' : 'Pull to refresh';
        }, { passive: true });

        shell.addEventListener('touchend', async () => {
            if (!pulling) return;
            pulling = false;
            ptr.classList.remove('ptr-pulling');
            if (pullDist >= 66) {
                ptr.classList.remove('ptr-ready');
                ptr.classList.add('ptr-refreshing');
                ptr.style.height = '44px';
                ptr.style.opacity = '1';
                if (ptrText) ptrText.textContent = 'Refreshing...';
                try {
                    await refreshCurrentPage();
                } catch (_) {}
                ptr.classList.remove('ptr-refreshing');
            }
            ptr.style.height = '0px';
            ptr.style.opacity = '0';
            if (ptrText) ptrText.textContent = 'Pull to refresh';
        }, { passive: true });
    }

    // Boot
    (async function boot() {
        initPullToRefresh();
        try {
            await api('bootstrap');
            render();
            if (Number(state.settings.pin_enabled) === 1 && !state.pinUnlocked) {
                showPinLockScreen(true);
            } else if (window.__pendingSharedFile) {
                const f = window.__pendingSharedFile;
                window.__pendingSharedFile = null;
                showSharedFileModal(f);
            }
        } catch (err) {
            toast('Error loading app: ' + err.message);
        } finally {
            setTimeout(() => {
                document.getElementById('splash-loader').classList.add('fade-out');
            }, 420);
        }
    })();
})();
