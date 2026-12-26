/**
 * Raseed Khata — 58mm (32-column) ESC/POS Binary Command Builder
 * Outputs Base64 bytes for Android Bluetooth SPP bridge (RaseedAndroid.printEscPos)
 */
window.EscPosBuilder = (function () {
    const ESC = 0x1B;
    const GS = 0x1D;
    const COLS = 32;

    function encodeText(str) {
        const bytes = [];
        for (let i = 0; i < str.length; i++) {
            const code = str.charCodeAt(i);
            bytes.push(code < 128 ? code : 0x3F);
        }
        return bytes;
    }

    function padLine(left, right) {
        const l = String(left);
        const r = String(right);
        const maxLeft = Math.max(1, COLS - r.length - 1);
        const trimmedLeft = l.length > maxLeft ? l.slice(0, maxLeft) : l;
        const spaces = Math.max(1, COLS - trimmedLeft.length - r.length);
        return trimmedLeft + ' '.repeat(spaces) + r;
    }

    function toBase64(byteArr) {
        const u8 = new Uint8Array(byteArr);
        let bin = '';
        for (let i = 0; i < u8.length; i++) {
            bin += String.fromCharCode(u8[i]);
        }
        return btoa(bin);
    }

    function formatRs(num) {
        return 'Rs ' + Math.round(Number(num) || 0).toLocaleString('en-US');
    }

    function formatDateTime(dtStr) {
        const d = dtStr ? new Date(dtStr.replace(' ', 'T')) : new Date();
        const dd = String(d.getDate()).padStart(2, '0');
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const yyyy = d.getFullYear();
        let h = d.getHours();
        const m = String(d.getMinutes()).padStart(2, '0');
        const ampm = h >= 12 ? 'PM' : 'AM';
        h = h % 12 || 12;
        return `${dd}-${mm}-${yyyy} ${h}:${m} ${ampm}`;
    }

    function buildBill(bill, settings) {
        const b = [];
        const push = (...arr) => b.push(...arr);
        const line = (txt = '') => push(...encodeText(txt + '\n'));

        // Init
        push(ESC, 0x40);
        // Center + Double height/width for Shop Name
        push(ESC, 0x61, 0x01);
        push(ESC, 0x45, 0x01);
        push(GS, 0x21, 0x11);
        line(settings.shop_name || 'Raseed Khata');
        push(GS, 0x21, 0x00);
        push(ESC, 0x45, 0x00);
        if (settings.address) line(settings.address);
        if (settings.phone) line(settings.phone);
        line('================================');

        push(ESC, 0x61, 0x00);
        line(padLine('Bill #' + bill.bill_number, formatDateTime(bill.created_at)));
        line('--------------------------------');

        (bill.items || []).forEach(it => {
            const label = it.qty > 1 ? `${it.name} x${it.qty}` : it.name;
            line(padLine(label, formatRs(it.line_total ?? it.price)));
        });

        line('--------------------------------');
        push(ESC, 0x45, 0x01);
        push(GS, 0x21, 0x01);
        line(padLine('TOTAL', formatRs(bill.total_amount)));
        push(GS, 0x21, 0x00);
        push(ESC, 0x45, 0x00);

        if (Number(bill.udhaar_amount) > 0) {
            line(padLine('Paid Now', formatRs(bill.paid_amount)));
            line(padLine('Udhaar Balance', formatRs(bill.udhaar_amount)));
        }

        push(ESC, 0x61, 0x01);
        line('================================');
        if (settings.receipt_footer) line(settings.receipt_footer);
        push(ESC, 0x64, 0x05);
        push(GS, 0x56, 0x42, 0x00); // Feed & cut cleanly past cutter blade
        return toBase64(b);
    }

    function buildBankReceipt(rec, settings) {
        const b = [];
        const push = (...arr) => b.push(...arr);
        const line = (txt = '') => push(...encodeText(txt + '\n'));

        push(ESC, 0x40);
        push(ESC, 0x61, 0x01);
        push(ESC, 0x45, 0x01);
        push(GS, 0x21, 0x01);
        line(settings.shop_name || 'Raseed Khata');
        push(GS, 0x21, 0x00);
        push(ESC, 0x45, 0x00);
        if (settings.phone) line(settings.phone);
        line('================================');
        line(rec.bank_name + ' - ' + rec.tx_type);
        line('--------------------------------');

        push(ESC, 0x61, 0x00);
        line(padLine('Date', formatDateTime(rec.created_at)));
        if (rec.party_name) line(padLine('Name', rec.party_name));
        if (rec.account_number) line(padLine('Account', rec.account_number));
        if (rec.tid) line(padLine('TID / Ref', rec.tid));
        if (Number(rec.fee) > 0) line(padLine('Fee', formatRs(rec.fee)));
        line('--------------------------------');
        push(ESC, 0x45, 0x01);
        push(GS, 0x21, 0x01);
        line(padLine('AMOUNT', formatRs(rec.amount)));
        push(GS, 0x21, 0x00);
        push(ESC, 0x45, 0x00);
        push(ESC, 0x61, 0x01);
        line('================================');
        if (settings.receipt_footer) line(settings.receipt_footer);
        push(ESC, 0x64, 0x05);
        push(GS, 0x56, 0x42, 0x00);
        return toBase64(b);
    }

    function buildClosing(closing, settings) {
        const b = [];
        const push = (...arr) => b.push(...arr);
        const line = (txt = '') => push(...encodeText(txt + '\n'));

        push(ESC, 0x40);
        push(ESC, 0x61, 0x01);
        push(ESC, 0x45, 0x01);
        line(settings.shop_name || 'Raseed Khata');
        push(ESC, 0x45, 0x00);
        line('DAY CLOSING REPORT');
        line('================================');
        push(ESC, 0x61, 0x00);
        line(padLine('Date', closing.closing_date));
        line(padLine('Earned Today', formatRs(closing.earned_total)));
        line(padLine('Moved Today', formatRs(closing.moved_total)));
        line(padLine('Receipts', String(closing.receipts_count)));
        line('--------------------------------');
        (closing.wallets || []).forEach(w => {
            line(padLine(w.name, formatRs(w.balance)));
        });
        if (closing.actual_cash !== null && closing.actual_cash !== undefined) {
            line('--------------------------------');
            line(padLine('Actual Cash', formatRs(closing.actual_cash)));
        }
        line('================================');
        push(ESC, 0x64, 0x05);
        push(GS, 0x56, 0x42, 0x00);
        return toBase64(b);
    }

    function buildWalletVoucher(v, settings) {
        const b = [];
        const push = (...arr) => b.push(...arr);
        const line = (txt = '') => push(...encodeText(txt + '\n'));

        push(ESC, 0x40);
        push(ESC, 0x61, 0x01);
        push(ESC, 0x45, 0x01);
        line(settings.shop_name || 'Raseed Khata');
        push(ESC, 0x45, 0x00);
        line('PAYMENT VOUCHER #W-' + v.id);
        line('================================');
        push(ESC, 0x61, 0x00);
        line(padLine('Date', formatDateTime(v.created_at)));
        line(padLine('Type', String(v.type || '').toUpperCase()));
        if (v.from_wallet_name) line(padLine('From', v.from_wallet_name));
        if (v.to_wallet_name) line(padLine('To', v.to_wallet_name));
        if (v.note) line('Note: ' + v.note);
        line('--------------------------------');
        push(ESC, 0x45, 0x01);
        line(padLine('AMOUNT', formatRs(v.amount)));
        push(ESC, 0x45, 0x00);
        push(ESC, 0x61, 0x01);
        line('================================');
        if (settings.receipt_footer) line(settings.receipt_footer);
        push(ESC, 0x64, 0x05);
        push(GS, 0x56, 0x42, 0x00);
        return toBase64(b);
    }

    function buildUdhaarVoucher(v, settings) {
        const b = [];
        const push = (...arr) => b.push(...arr);
        const line = (txt = '') => push(...encodeText(txt + '\n'));

        push(ESC, 0x40);
        push(ESC, 0x61, 0x01);
        push(ESC, 0x45, 0x01);
        line(settings.shop_name || 'Raseed Khata');
        push(ESC, 0x45, 0x00);
        line('UDHAAR VOUCHER #U-' + v.id);
        line('================================');
        push(ESC, 0x61, 0x00);
        line(padLine('Date', formatDateTime(v.created_at)));
        line(padLine('Customer', v.customer_name || ''));
        if (v.customer_phone) line(padLine('Phone', v.customer_phone));
        line(padLine('Type', v.type === 'got' ? 'Payment Received' : 'Udhaar Given'));
        if (v.wallet_name) line(padLine('Wallet', v.wallet_name));
        if (v.note) line('Note: ' + v.note);
        line('--------------------------------');
        push(ESC, 0x45, 0x01);
        line(padLine('AMOUNT', formatRs(v.amount)));
        push(ESC, 0x45, 0x00);
        line(padLine('Net Balance', formatRs(v.customer_balance)));
        push(ESC, 0x61, 0x01);
        line('================================');
        if (settings.receipt_footer) line(settings.receipt_footer);
        push(ESC, 0x64, 0x05);
        push(GS, 0x56, 0x42, 0x00);
        return toBase64(b);
    }

    function appendShopHeader(b, settings) {
        const push = (...arr) => b.push(...arr);
        const line = (txt = '') => push(...encodeText(txt + '\n'));
        push(ESC, 0x40);
        push(ESC, 0x61, 0x01);
        push(GS, 0x21, 0x11);
        push(ESC, 0x45, 0x01);
        line(settings.shop_name || 'Raseed Khata');
        push(GS, 0x21, 0x00);
        push(ESC, 0x45, 0x00);
        if (settings.address) line(settings.address);
        if (settings.phone) line(settings.phone);
        line('================================');
    }

    function buildHeaderOnly(settings) {
        const b = [];
        appendShopHeader(b, settings);
        return toBase64(b);
    }

    function loadImage(src) {
        return new Promise((resolve, reject) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = () => reject(new Error('Failed to load image for thermal printing'));
            img.src = src;
        });
    }

    async function buildImageWithHeader(src, settings) {
        const img = await loadImage(src);
        const targetW = 384; // 58mm thermal width (48 bytes/row)
        const scale = targetW / (img.naturalWidth || img.width || targetW);
        const targetH = Math.min(1800, Math.max(1, Math.round((img.naturalHeight || img.height || targetW) * scale)));

        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, targetW, targetH);
        ctx.drawImage(img, 0, 0, targetW, targetH);

        const data = ctx.getImageData(0, 0, targetW, targetH).data;
        const widthBytes = targetW / 8; // 48
        const raster = new Array(widthBytes * targetH);

        for (let y = 0; y < targetH; y++) {
            for (let xb = 0; xb < widthBytes; xb++) {
                let byte = 0;
                for (let bit = 0; bit < 8; bit++) {
                    const x = xb * 8 + bit;
                    const idx = (y * targetW + x) * 4;
                    const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
                    if (lum < 145) {
                        byte |= (0x80 >> bit);
                    }
                }
                raster[y * widthBytes + xb] = byte;
            }
        }

        const b = [];
        const push = (...arr) => b.push(...arr);
        const line = (txt = '') => push(...encodeText(txt + '\n'));

        appendShopHeader(b, settings);
        push(ESC, 0x61, 0x01);
        // GS v 0 m xL xH yL yH d1...dk
        push(GS, 0x76, 0x30, 0x00, widthBytes & 0xFF, (widthBytes >> 8) & 0xFF, targetH & 0xFF, (targetH >> 8) & 0xFF);
        for (let i = 0; i < raster.length; i++) b.push(raster[i]);
        line('');
        line('================================');
        if (settings.receipt_footer) line(settings.receipt_footer);
        line('\n\n');
        push(GS, 0x56, 0x00);
        return toBase64(b);
    }

    return { buildBill, buildBankReceipt, buildClosing, buildWalletVoucher, buildUdhaarVoucher, buildHeaderOnly, buildImageWithHeader, formatRs, formatDateTime };
})();
