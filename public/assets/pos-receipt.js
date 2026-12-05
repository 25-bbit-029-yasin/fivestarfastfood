/* Five Star receipts - ported 1:1 from the POS (src/services/print.js): same kitchen slip, customer receipt, CSS and print sequencing. */
(function(){
const PAYMENT_METHOD_LABELS = {
  cash: 'CASH',
  card: 'CARD',
  online: 'ONLINE',
  credit: 'CREDIT',
  cod: 'CASH ON DELIVERY',
  advance: 'ADVANCE PAYMENT'
};



function esc(value) {
  return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function fmtMoney(currency, n) {
  const v = Number(n) || 0;
  const text = Number.isInteger(v)
    ? v.toLocaleString('en-US')
    : v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${currency} ${text}`;
}

function fmtQty(q) {
  const v = Number(q) || 0;
  return Number.isInteger(v) ? String(v) : String(Number(v.toFixed(3)));
}

function orderDateParts(order) {
  const d = new Date(order.created_at);
  return {
    date: d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true })
  };
}

// ---------------------------------------------------------------------------
// Payment helpers (derived from the real order data, never from the UI)
// ---------------------------------------------------------------------------
function isDelivery(order) {
  return order.order_type === 'delivery';
}

function isPaid(order) {
  return order.payment_status !== 'unpaid';
}

function paymentMethodLabel(order) {
  const m = String(order.payment_method || 'cash').toLowerCase();
  return PAYMENT_METHOD_LABELS[m] || m.toUpperCase();
}

/** Text printed on the customer receipts. */
function customerPaymentStatus(order) {
  if (!isPaid(order)) return 'UNPAID';
  return order.payment_method === 'advance' ? 'PAID / ADVANCE' : 'PAID';
}

/** Text printed on the Kitchen Delivery Slip. */
function kitchenPaymentStatus(order) {
  if (!isPaid(order)) return 'UNPAID';
  return order.payment_method === 'advance' ? 'ADVANCE PAID' : 'PAID';
}

// ---------------------------------------------------------------------------
// Shared styling
// ---------------------------------------------------------------------------
function paperMetrics(paperSize) {
  const is58 = paperSize === '58mm';
  const isA4 = paperSize === 'A4';
  return {
    is58,
    isA4,
    width: is58 ? '48mm' : isA4 ? '100%' : '72mm',
    maxWidth: is58 ? '58mm' : isA4 ? '190mm' : '80mm',
    base: is58 ? 11 : isA4 ? 15 : 13
  };
}

function documentCss(paperSize) {
  const m = paperMetrics(paperSize);
  return `
    @page { margin: 0; size: ${m.isA4 ? 'A4' : 'auto'}; }
    * { box-sizing: border-box; }
    html, body { margin: 0; padding: 0; background: #fff; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body {
      font-family: ${m.isA4 ? "'Segoe UI', Arial, sans-serif" : "'Courier New', Courier, monospace"};
      color: #000;
      font-size: ${m.base}px;
      line-height: 1.3;
    }
    .receipt {
      width: ${m.width};
      max-width: ${m.maxWidth};
      margin: 0 auto;
      padding: ${m.isA4 ? '12mm 10mm' : '8px 6px 14px'};
      page-break-after: always;
      break-after: page;
      ${m.isA4 ? '' : 'page-break-inside: avoid;'}
    }
    .receipt:last-of-type { page-break-after: auto; break-after: auto; }
    .center { text-align: center; }
    .bold { font-weight: 700; }
    .row { display: flex; justify-content: space-between; gap: 6px; margin: 2px 0; }
    .row > span:last-child { text-align: right; }
    .dash { border-top: 1px dashed #000; margin: 6px 0; }
    .solid { border-top: 2px solid #000; margin: 6px 0; }
    .logo { max-width: ${m.is58 ? '90px' : '120px'}; max-height: 64px; object-fit: contain; display: block; margin: 0 auto 4px; }
    .shop { font-size: ${m.base + 4}px; font-weight: 900; text-transform: uppercase; letter-spacing: .3px; }
    .small { font-size: ${m.base - 2}px; }
    .box { border: 2px solid #000; text-align: center; font-weight: 900; padding: 4px 6px; margin: 6px 0; letter-spacing: 1px; }
    .box.inverse { background: #000; color: #fff; }
    .big { font-size: ${m.base + 9}px; }
    .mid { font-size: ${m.base + 3}px; }
    .item, .k-item, .row { break-inside: avoid; page-break-inside: avoid; }
    .item { margin: 5px 0; padding-bottom: 4px; border-bottom: 1px dotted #777; }
    .item-name { font-weight: 700; }
    .k-item { display: flex; gap: 8px; margin: 6px 0; padding-bottom: 5px; border-bottom: 1px dotted #777; font-size: ${m.base + 3}px; font-weight: 700; }
    .k-qty { min-width: 2.4em; font-weight: 900; }
    .k-size { font-size: ${m.base}px; font-weight: 600; }
    .total-row { font-size: ${m.base + 4}px; font-weight: 900; }
    .footer { white-space: pre-line; text-align: center; font-size: ${m.base - 2}px; margin-top: 8px; }
    .preview-label { display: none; }
    .pay-qr { margin-top: 8px; text-align: center; break-inside: avoid; page-break-inside: avoid; }
    .pay-qr-title { font-weight: 900; letter-spacing: .5px; margin-bottom: 4px; }
    .pay-qr-grid { display: flex; flex-direction: row; flex-wrap: wrap; align-items: flex-start; justify-content: center; gap: 3mm 2mm; }
    .pay-qr-item { text-align: center; break-inside: avoid; page-break-inside: avoid; width: var(--qr-w, 36mm); }
    .pay-qr-img { display: block; margin: 0 auto 2px; box-sizing: content-box; background: #fff; padding: 0.8mm;
      width: calc(var(--qr-w, 36mm) - 1.6mm); height: calc(var(--qr-w, 36mm) - 1.6mm);
      object-fit: contain; image-rendering: pixelated; }
    .pay-qr-line { font-size: ${m.base - 1}px; line-height: 1.25; word-break: break-word; overflow-wrap: anywhere; }
    .pay-qr.narrow .pay-qr-line { font-size: ${m.base - 3}px; line-height: 1.2; }
    @media screen {
      html { background: #e2e8f0; }
      body { padding: 12px 0; }
      .receipt { background: #fff; margin: 0 auto 18px; box-shadow: 0 2px 8px rgba(0,0,0,.18); border-radius: 3px; }
      .preview-label {
        display: block; width: ${m.width}; max-width: ${m.maxWidth}; margin: 0 auto 4px;
        font: 700 11px/1.2 system-ui, Arial, sans-serif; color: #334155; text-transform: uppercase; letter-spacing: .4px;
      }
    }
    @media print { .preview-label { display: none !important; } html { background: #fff; } body { padding: 0; } }
  `;
}

/** Up to three "scan to pay" QR options (QR image, bank name, account title, account number). Empty = nothing printed. */
function paymentQrBlock(shop) {
  const list = (shop && shop.paymentQr) || [];
  if (!list.length) return '';
  // QR codes sit side by side. Each is as large as the paper allows (never below 20 mm so it stays scannable);
  // if they cannot fit in one row on a narrow paper they wrap to the next row.
  const paper = shop.paperSize || '80mm';
  const usable = paper === 'A4' ? 180 : paper === '58mm' ? 44 : 68;     // printable width in mm
  const gap = 2, minQr = 20, maxQr = paper === 'A4' ? 50 : 40;
  const perRow = Math.max(1, Math.min(list.length, Math.floor((usable + gap) / (minQr + gap))));
  const itemMm = Math.max(minQr, Math.min(maxQr, Math.floor(((usable - gap * (perRow - 1)) / perRow) * 10) / 10));
  const items = list.map((q) => `
      <div class="pay-qr-item">
        <img class="pay-qr-img" src="${esc(q.image)}" alt="QR ${q.slot}">
        ${q.bankName ? `<div class="pay-qr-line bold">${esc(q.bankName)}</div>` : ''}
        ${q.accountTitle ? `<div class="pay-qr-line">${esc(q.accountTitle)}</div>` : ''}
        ${q.accountNumber ? `<div class="pay-qr-line bold">${esc(q.accountNumber)}</div>` : ''}
      </div>`).join('');
  return `
    <div class="dash"></div>
    <div class="pay-qr${itemMm < 30 ? ' narrow' : ''}" data-pay-qr="${list.length}" style="--qr-w:${itemMm}mm">
      <div class="pay-qr-title">SCAN TO PAY</div>
      <div class="pay-qr-grid">${items}</div>
    </div>`;
}

function headerBlock(shop, extraLine) {
  return `
    <div class="center">
      <img class="logo" src="${esc(shop.logo)}" alt="" onerror="this.style.display='none'">
      <div class="shop">${esc(shop.name)}</div>${shop.header?`<div class="small bold" style="white-space:pre-line">${esc(shop.header)}</div>`:''}
      ${extraLine || ''}
    </div>`;
}

// ---------------------------------------------------------------------------
// Kitchen slip (no prices, no totals, no phone, no billing)
// ---------------------------------------------------------------------------
function renderKitchenSlip(order, shop) {
  const { date, time } = orderDateParts(order);
  const delivery = isDelivery(order);

  const items = (order.items || []).map((item) => `
    <div class="k-item">
      <span class="k-qty">${esc(fmtQty(item.quantity))} x</span>
      <span>
        ${esc(item.product_name)}
        ${item.size_name ? `<div class="k-size">${esc(item.size_name)}</div>` : ''}
      </span>
    </div>`).join('');

  const where = delivery
    ? ''
    : `<div class="box big">TABLE: ${esc(order.table_number || '-')}</div>`;

  return `
  <section class="receipt kitchen" data-receipt="${delivery ? 'kitchen_delivery_slip' : 'kitchen_order_slip'}">
    ${headerBlock(shop, `<div class="bold" style="margin-top:2px;">${delivery ? 'KITCHEN DELIVERY SLIP' : 'KITCHEN ORDER'}</div>`)}
    <div class="dash"></div>
    <div class="row"><span>Date: <b>${esc(date)}</b></span><span>Time: <b>${esc(time)}</b></span></div>
    <div class="row mid"><span>Order #</span><span class="bold">${esc(order.order_number)}</span></div>
    ${where}
    <div class="solid"></div>
    ${items}
  </section>`;
}

// ---------------------------------------------------------------------------
// Customer receipt (dine-in paid receipt / delivery receipt)
// ---------------------------------------------------------------------------
function renderCustomerReceipt(order, shop, copy) {
  const { date, time } = orderDateParts(order);
  const delivery = isDelivery(order);
  const paid = isPaid(order);
  const cur = shop.currency;

  const items = (order.items || []).map((item) => `
    <div class="item">
      <div class="item-name">${esc(item.product_name)}${item.size_name ? ` <span class="small">(${esc(item.size_name)})</span>` : ''}</div>
      <div class="row small"><span>${esc(fmtQty(item.quantity))} x ${esc(fmtMoney(cur, item.unit_price))}</span><span class="bold">${esc(fmtMoney(cur, item.item_subtotal))}</span></div>
    </div>`).join('');

  const statusBanner = delivery
    ? (paid
      ? ''
      : `<div class="center bold">PAYMENT PENDING - COLLECT ${esc(fmtMoney(cur, order.grand_total))} ON DELIVERY</div>`)
    : '';

  const received = paid && order.payment_method === 'cash' && Number(order.amount_received) > 0
    ? `<div class="row small"><span>Cash Received</span><span>${esc(fmtMoney(cur, order.amount_received))}</span></div>
       <div class="row small"><span>Change</span><span>${esc(fmtMoney(cur, order.change_returned))}</span></div>`
    : '';

  return `
  <section class="receipt customer" data-receipt="${delivery ? 'customer_delivery_receipt' : 'customer_paid_receipt'}">
    ${headerBlock(shop, `
      <div class="small" style="margin-top:2px;">${esc(shop.address)}</div>
      <div class="small bold">Phone: ${esc(shop.phone)}</div>`)}
    <div class="dash"></div>
    <div class="row"><span>Date: <b>${esc(date)}</b></span><span>Time: <b>${esc(time)}</b></span></div>
    <div class="row"><span>Order #</span><span class="bold">${esc(order.order_number)}</span></div>
    <div class="dash"></div>
    <div class="row"><span>Customer:</span><span class="bold">${esc(order.customer_name || 'Walk-in Customer')}</span></div>
    <div class="row"><span>Phone:</span><span>${esc(order.customer_phone || '-')}</span></div>
    ${delivery ? `<div style="margin:2px 0;"><span>Address:</span> <b>${esc(order.customer_address || '-')}</b></div>` : ''}
    ${statusBanner}
    <div class="solid"></div>
    ${items}
    <div class="dash"></div>
    ${delivery ? `<div class="row"><span>Products Subtotal</span><span>${esc(fmtMoney(cur, order.subtotal))}</span></div>` : `<div class="row"><span>Subtotal</span><span>${esc(fmtMoney(cur, order.subtotal))}</span></div>`}
    ${Number(order.discount_amount) > 0 ? `<div class="row"><span>Discount</span><span>- ${esc(fmtMoney(cur, order.discount_amount))}</span></div>` : ''}
    ${delivery ? `<div class="row"><span>Delivery Charges</span><span>${Number(order.delivery_charge) > 0 ? esc(fmtMoney(cur, Number(order.delivery_charge))) : 'FREE'}</span></div>
    <div class="row bold"><span>Subtotal After Delivery</span><span>${esc(fmtMoney(cur, Math.max(0, Number(order.subtotal) - (Number(order.discount_amount) || 0)) + (Number(order.delivery_charge) || 0)))}</span></div>` : ''}
    ${Number(order.tax_amount) > 0 ? `<div class="row"><span>Tax (${esc(order.tax_rate)}%)</span><span>${esc(fmtMoney(cur, order.tax_amount))}</span></div>` : ''}
    <div class="solid"></div>
    <div class="row total-row"><span>TOTAL</span><span>${esc(fmtMoney(cur, order.grand_total))}</span></div>
    <div class="solid"></div>
    <div class="row"><span>Payment Method</span><span class="bold">${esc(paymentMethodLabel(order))}</span></div>
    ${received}
    ${paymentQrBlock(shop)}
    <div class="dash"></div>
    <div class="footer">${esc(shop.footer)}</div>
  </section>`;
}

// ---------------------------------------------------------------------------
// Print job = ordered list of receipts
// ---------------------------------------------------------------------------
function planReceipts(order, mode) {
  const delivery = isDelivery(order);
  if (mode === 'first') {
    return delivery
      ? [
        { type: 'kitchen_delivery_slip', label: 'Kitchen Delivery Slip' },
        { type: 'customer_delivery_receipt', label: 'Customer Delivery Receipt (1st)', copy: { n: 1, of: 2 } },
        { type: 'customer_delivery_receipt', label: 'Customer Delivery Receipt (2nd)', copy: { n: 2, of: 2 } }
      ]
      : [
        { type: 'kitchen_order_slip', label: 'Kitchen Order Slip' },
        { type: 'customer_paid_receipt', label: 'Customer Paid Receipt' }
      ];
  }
  if (mode === 'kitchen') {
    // Manual, explicit "the kitchen slip did not come out" request (never automatic)
    return [delivery
      ? { type: 'kitchen_delivery_slip', label: 'Kitchen Delivery Slip' }
      : { type: 'kitchen_order_slip', label: 'Kitchen Order Slip' }];
  }
  // reprint: customer receipt ONLY, one copy, never a kitchen slip
  return [delivery
    ? { type: 'customer_delivery_receipt', label: 'Customer Delivery Receipt' }
    : { type: 'customer_paid_receipt', label: 'Customer Paid Receipt' }];
}

function buildPrintJob(order, { mode = 'reprint', paperSize = '80mm', shop: _s, only } = {}) {
  const opts = { shop: _s };
  const printMode = mode === 'first' || mode === 'kitchen' ? mode : 'reprint';
  const shop = Object.assign({}, opts.shop || {});
  shop.paperSize = paperSize;
  shop.paymentQr = Array.isArray((opts.shop||{}).paymentQr) ? opts.shop.paymentQr : [];
  let plan = planReceipts(order, printMode);
  if (only) plan = only;
  const total = plan.length;

  const receipts = plan.map((r, i) => {
    const fragment = r.type.startsWith('kitchen')
      ? renderKitchenSlip(order, shop)
      : renderCustomerReceipt(order, shop, r.copy);
    return { ...r, sequence: i + 1, html: fragment };
  });

  const body = receipts.map((r) =>
    `<div class="preview-label">Receipt ${r.sequence} of ${total} - ${esc(r.label)}</div>${r.html}`).join('\n');

  const html = `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8">
  <title>${esc(order.order_number)}</title>
  <style>${documentCss(paperSize)}</style>
</head>
<body>
${body}
</body>
</html>`;

  return {
    mode: printMode,
    orderNumber: order.order_number,
    orderType: order.order_type || 'dine_in',
    receiptCount: total,
    receipts: receipts.map(({ type, label, sequence, copy }) => ({ type, label, sequence, copy: copy || null })),
    html
  };
}

/** Backwards compatible helper: the single customer receipt (reprint style). */
function generateReceiptHtml(order, options = {}) {
  return buildPrintJob(order, { mode: 'reprint', paperSize: options.paperSize || '80mm' }).html;
}


/* ---- WordPress adapters ---- */
var POS_LOGO_SECTIONS_FAST=['fastfood','drinks'];
function itemSection(it, catalog){
  var p=(catalog||{})[it.id]; var sec=(it.section|| (p&&p.section) || '').toLowerCase(); var cat=(it.category||(p&&p.category)||'').toLowerCase();
  if(sec==='sweets'||/sweet|barfi|faluda|falooda|ladoo|shake|juice/.test(cat))return 'sweets';
  if(sec==='fastfood'||sec==='drinks'||sec==='drink')return 'fastfood';
  if(it.type==='deal'||sec==='deal')return 'mixed';
  return 'mixed';
}
/* Only Fast Food (burgers, fast food, drinks) = POS logo. Only Sweets / Fast Food + Sweets / anything mixed = Website logo. */
function chooseLogo(order, catalog, urls){
  var kinds={};(order.items||[]).forEach(function(i){kinds[itemSection(i,catalog)]=1});
  var k=Object.keys(kinds);
  if(k.length===1&&k[0]==='fastfood')return {url:urls.pos,kind:'POS Logo'};
  return {url:urls.site,kind:'Website Logo'};
}
function toPosOrder(o){
  var items=(o.items||[]).map(function(i){
    var nm=String(i.name||''), size=i.size?String(i.size):'';
    return {product_name:nm,size_name:size?size.charAt(0).toUpperCase()+size.slice(1):'',quantity:Number(i.quantity)||1,unit_price:Number(i.price)||0,item_subtotal:Number(i.lineTotal)||((Number(i.price)||0)*(Number(i.quantity)||1))};
  });
  var sub=items.reduce(function(a,i){return a+i.item_subtotal},0), total=Number(o.total)||sub;
  var adv=o.paymentMethod==='advance';
  return {order_number:o.id,created_at:o.createdAt,order_type:'delivery',customer_name:o.customer||'Walk-in Customer',customer_phone:o.phone||'',customer_address:o.address||'',
    items:items,subtotal:sub,discount_amount:0,delivery_charge:Math.max(0,total-sub),tax_amount:0,grand_total:total,payment_method:adv?'advance':'cod',payment_status:adv?'paid':'unpaid',table_number:''};
}
window.FSWReceipt={buildPrintJob:buildPrintJob,toPosOrder:toPosOrder,chooseLogo:chooseLogo,planReceipts:planReceipts,renderKitchenSlip:renderKitchenSlip,renderCustomerReceipt:renderCustomerReceipt,documentCss:documentCss,esc:esc};
})();
