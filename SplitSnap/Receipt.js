// Prices are cents. Each rate is in ten-thousandths of a percent.
function rateCharge(subtotal, rates) {
    return Math.round(subtotal * rates.reduce((a,b)=>a+b,0) / 1000000);
}

function split(receipt, chosen) {
    let base = 0;
    const lines = receipt.items.map(({amount, quantity}, i) => {
        const count = chosen[i];
        if (![count, quantity, amount].every(Number.isSafeInteger) ||
            count < 0 || count > quantity || quantity < 1 || amount < 0)
            throw new RangeError('Invalid portion');
        base += amount;
        return Math.round(amount * count / quantity);
    });
    const subtotal = lines.reduce((a,b)=>a+b,0);
    const {taxRates, serviceRates} = receipt;
    const tax = rateCharge(subtotal,taxRates);
    // Combine once before rounding. Keep the breakdown equal to the final amount.
    const combined = rateCharge(subtotal,receipt.included ? serviceRates : taxRates.concat(serviceRates));
    const service = receipt.included ? combined : combined - tax;
    const discount = base ? Math.round(subtotal * receipt.discount / base) : 0;
    const rounding = receipt.rounding && receipt.items.every((item,i)=>chosen[i]===item.quantity)
        ? receipt.rounding : 0;
    return {lines, subtotal, tax, service, discount, ...(rounding ? {rounding} : {}),
        total:subtotal + combined - discount + rounding};
}

function cents(text) {
    const s = String(text).replace(/[^\d.,]/g,'');
    if (!s) return null;
    const sep = Math.max(s.lastIndexOf(','),s.lastIndexOf('.'));
    const decimal = sep >= 0 && s.length - sep <= 3;
    const value = Number((decimal ? s.slice(0,sep) : s).replace(/[.,]/g,'')) * 100 +
        (decimal ? Number(s.slice(sep+1).padEnd(2,'0')) : 0);
    return Number.isSafeInteger(value) && value <= 999999999 ? value : null;
}

const subtotalLabel = /^(?:sub[\s.-]*t[o0]ta[l1i]|小计|小計|合計前|商品合计|sous-total|중간합계)/i;
const totalLabel = /^(?:(?:grand|net|amount|balance|bill|final)\s*)?(?:total\b(?!\s+tax)|due\b|合计|合計|应付|應付|实付|實付|总计|總計|总额|總額|gesamt|합계|총액)/i;
const paymentLabel = /^(?:qr\b|duitnow\b|rounding\b|change\b|thank\s*you\b|paid\b|payment\b|tender\b|找零|支付|收款|お釣り)/i;
const quantityMark = /^(\d{1,3}|[il|])\s*[x×*](?=\s|[^\d]|$)/i;

// Vision boxes use top-down coordinates here. A curved receipt can put the
// right-hand total a full text height above its dish, even on the next OCR row.
function receiptLines(boxes) {
    const sorted = boxes.map(b=>({...b,text:b.text.trim()})).sort((a,b)=>a.y-b.y || a.x-b.x);
    function ordinary(parts) {
        const rows = [];
        for (const box of parts) {
            const last = rows[rows.length-1];
            if (last && box.y-last[0].y < Math.max(last[0].h,box.h)*0.65) last.push(box);
            else rows.push([box]);
        }
        return rows.map(row=>row.sort((a,b)=>a.x-b.x).map(b=>b.text).join(' '));
    }
    const anchors = sorted.filter(b=>quantityMark.test(b.text) || /^\d{1,3}k\b/i.test(b.text));
    if (anchors.length < 2) return ordinary(sorted);
    const first = anchors[0], last = anchors[anchors.length-1];
    const footer = sorted.find(b=>b.y>last.y && (subtotalLabel.test(b.text) || totalLabel.test(b.text)));
    const start = first.y - first.h*1.65;
    const end = footer ? footer.y - footer.h*0.55 : last.y + last.h*1.55;
    const header = ordinary(sorted.filter(b=>b.y<start));
    const table = header.some(line=>/\bu\.?\s*p\b|unit\s*price|单价|單價/i.test(line));
    if (!table && !sorted.some(b=>b.y>=start && b.y<end && /^\d+[.,]\d{2}$/.test(b.text)))
        return ordinary(sorted);
    // When OCR misses "1x", a name aligned with a separate amount between
    // two quantity rows still starts its own dish. Keep unpriced wraps attached.
    for (const box of sorted) {
        if (box.y <= first.y || box.y >= last.y || box.x > first.x+2.5*first.h ||
            !/\p{L}/u.test(box.text) || anchors.some(a=>Math.abs(a.y-box.y)<1.6*Math.max(a.h,box.h))) continue;
        const hasPrice = sorted.some(p=>p.x>box.x && Math.abs(p.y-box.y)<box.h &&
            /^\d+[.,]\d{2}$/.test(p.text) && !anchors.some(a=>Math.abs(a.y-p.y)<a.h*1.5));
        if (hasPrice || /\s\d+[.,]\d{2}$/.test(box.text)) anchors.push(box);
    }
    anchors.sort((a,b)=>a.y-b.y);
    const lines = anchors.map((anchor,i)=>{
        const prev = anchors[i-1], next = anchors[i+1];
        const words = [], prices = [];
        for (const box of sorted) {
            if (box.y < start || box.y >= end) continue;
            const value = box.text;
            // Don't append fragments of a damaged numeric column to a wrapped dish name.
            if (box.x>anchor.x && /^(?:\d+[.,]|[iIl]O)$/.test(value)) continue;
            const price = value.match(/(?:^|\s)((?:\d+[.,]\d{2}\s*)+)$/);
            const title = price ? value.slice(0,price.index).trim() : value;
            if (price && (!prev || box.y >= (prev.y+anchor.y)/2) &&
                (!next || box.y < (anchor.y+next.y)/2)) {
                prices.push({x:box.x,text:price[1]});
            }
            // A wrapped name can occupy several lines up to the next quantity.
            if (title && box.y >= anchor.y-anchor.h*0.9 && (!next || box.y < next.y-next.h*0.9)
                && !/^[\s_.-]+$/.test(title)) {
                words.push({...box, y: Math.abs(box.y-anchor.y)<anchor.h*0.9 ? anchor.y : box.y, text:title});
            }
        }
        const title = ordinary(words.sort((a,b)=>a.y-b.y)).join(' ').replace(/^[il|]\s*[x×*]/i,'1x').replace(/^(\d+)k\s/i,'$1x ');
        return [title,...prices.sort((a,b)=>a.x-b.x).map(p=>p.text)].join(' ');
    });
    const tail = sorted.filter(b=>b.y>=end);
    // Correct the vertical offset of the totals column relative to its labels.
    if (footer && !/\d[.,]\d{2}/.test(footer.text)) {
        const amount = tail.find(b=>b.x>footer.x && /^\d+[.,]\d{2}$/.test(b.text));
        if (amount && Math.abs(amount.y-footer.y)<footer.h*1.35) {
            const delta = amount.y-footer.y;
            for (const b of tail) {
                if (b.x>footer.x && /^\d+[.,]\d{2}$/.test(b.text)) b.y -= delta;
            }
        }
    }
    return [...header,...lines,...ordinary(tail.sort((a,b)=>a.y-b.y))];
}

// Repair OCR lookalikes only inside a currency amount with two decimal places.
function normalizePrices(source) {
    return source.normalize('NFKC')
        .replace(/\bRM[ \t]*([0-9GOIl]{1,6})[ \t]*[.,][ \t]*([0-9GOIl]{2})\b/gi,
            (_,whole,fraction)=>'RM'+(whole+'.'+fraction).replace(/G/gi,'6').replace(/O/gi,'0').replace(/[Il]/gi,'1'))
        .replace(/(\d)[ \t]*([.,])[ \t]*(\d{2})\b/g,'$1$2$3');
}

function parseReceipt(source, model) {
    const text = normalizePrices(source);
    const symbol = (text.match(/(?:US\$|HK\$|S\$|NT\$|[$€£¥₩₹฿]|\b(?:RM|MYR|USD|CNY|JPY|SGD|EUR|HKD|KRW|AUD|GBP)(?=\b|\d))/i)||[''])[0].toUpperCase();
    const money = /(?:US\$|HK\$|S\$|NT\$|\b(?:RM|MYR|USD|CNY|JPY|SGD|EUR|HKD|KRW|AUD|GBP)(?=\b|\d)|[$€£¥₩₹฿])\s*|[元円원]\s*$/gi;
    const taxLabel = /^(?:(?:incl(?:uded)?\.?|excl\.?|sales|service|state|local|total)\s*)?(?:tax(?:es)?|sst|gst|vat|iva|tva|mwst|hst|pst|qst)(?=\b|\d)|^(?:含税|含稅|税|稅|消费税|消費税|内税|부가세)/i;
    const isIncluded = /(?:incl(?:uded)?\.?\s*(?:tax|gst|vat|sst)|(?:tax|gst|vat|sst)\s*incl|含税|含稅|税込|内税|TTC\b)/i.test(text);
    const values = new Set(), dishValues = new Set();
    let inSummary = false;
    const taxRates = [], serviceRates = [];
    let printedBase = 0, unratedTax = 0, unratedService = 0, rounding = 0;
    let items = [], tax = 0, service = 0, discount = 0, printed = null, usedAI = false;
    const rows = text.split(/\n/);
    for (let index=0; index<rows.length; index++) {
        const raw = rows[index];
        let row = raw.replace(money,'').trim();
        const serviceLabel = /^(?:service|svc|s\/c|tip\b|gratuity|服务费|服務費|小费|小費|サービス料|봉사료|propina)/i;
        const label = row.replace(/^\d+(?:[.,]\d+)?\s*%\s*/, '').replace(/^(?:gov(?:t|ernment)?\.?)\s+/i,'');
        if (/^(?:(?:sst|gst|vat|tax)\s*(?:id|reg|no|number)|bill\s*no|pax|lot\s*no)\b/i.test(label)) continue;
        const taxRow = taxLabel.test(label) || /^(?:city|county|municipal|federal|provincial)\s+tax\b/i.test(label);
        const serviceRow = !taxRow && serviceLabel.test(label);
        const subtotal = subtotalLabel.test(label);
        const total = totalLabel.test(label) && (items.length>0 || /\d[.,]\d{2}/.test(label));
        if (subtotal || total || paymentLabel.test(label) || taxRow || serviceRow) {
            if (subtotal || total || paymentLabel.test(label)) inSummary = true;
            const next = (rows[index+1] || '').replace(money,'').trim();
            if (!/\d[.,]\d{2}/.test(row) && /^\d+[.,]\d{2}$/.test(next)) {
                row += ' '+next;
                index++;
            }
        }
        const rated = row.includes('%');
        if (taxRow && /^total\s+tax/i.test(label) && (tax || taxRates.length)) continue;
        if (taxRow || serviceRow) {
            row = row.replace(/(\d+(?:[.,]\d+)?)\s*%/g, (_,value) => {
                const rate = Math.round(Number(value.replace(',','.')) * 10000);
                if (rate <= 1000000) (taxRow ? taxRates : serviceRates).push(rate);
                return '';
            }).trim();
            if (rated && /^tax\s*#?\d{1,2}$/i.test(row)) continue;
        }
        const last = row.match(/(\d[\d,.]*)\s*[-)]?$/);
        if (!last) continue;
        const amount = cents(last[1]);
        if (amount == null) continue;
        values.add(amount);
        let name = row.slice(0,last.index).trim();
        if (/^rounding\b/i.test(name)) {
            if (amount < 100) rounding = /[-−–]/.test(name) ? -amount : amount;
            continue;
        }
        if (subtotal) {
            printedBase = amount;
            continue;
        }
        if (/^(?:invoice|receipt|order|table|date|time|tel|phone|no\.|单号|日期|电话|#)/i.test(name)) continue;
        if (!inSummary && !taxRow && !serviceRow) dishValues.add(amount);
        if (!name) continue;
        if (taxRow) {
            tax += amount;
            if (!rated) unratedTax += amount;
            continue;
        }
        if (serviceRow) {
            service += amount;
            if (!rated) unratedService += amount;
            continue;
        }
        if (/^(?:discount|promo|coupon|优惠|折扣|折讓|折扣券|値引|rabais|remise|descuento|할인)/i.test(name)) { discount += amount; continue; }
        if (name.endsWith('-')) continue;
        if (totalLabel.test(name)) {
            // Vision can drop the cents from an oversized final price.
            if (/after\s+rounding/i.test(name) && printed != null && rounding && !/[.,]/.test(last[1])
                && Math.floor((printed+rounding)/100)*100 === amount) printed += rounding;
            else printed = amount;
            continue;
        }
        if (inSummary) continue;
        if (/^(?:cash|card|change|paid|visa|mastercard|payment|tender|rounding|balance|qty|现金|現金|找零|支付|收款|数量|お預り|お釣り|現金)/i.test(name)) continue;
        if (!/[.,]\d{1,2}$/.test(last[1]) && !symbol && !/[元円원\u3400-\u9fff]/.test(raw)) continue;
        name = name.replace(/\s+@?\s*\d+[.,]\d{1,2}\s*$/,'').trim();
        const columns = name.match(/\s+(\d{1,3})(?:份|杯|个|個)?\s+(\d+)$/);
        if (columns && Number(columns[1]) * cents(columns[2]) === amount)
            name = name.slice(0,name.lastIndexOf(' ')).trim();
        name = name.replace(/^[il|]\s*[x×*]/i, '1x');
        const prefix = name.match(/^(\d{1,3})(?:\s*[x×*]\s*|\s+)/i);
        const suffix = name.match(/(?:\s*[x×*]\s*|\s+)(\d{1,3})\s*(?:份|杯|个|個)?$/i);
        const quantity = Number(prefix?.[1] || suffix?.[1] || 1);
        if (prefix) name = name.slice(prefix[0].length);
        else if (suffix) name = name.slice(0,suffix.index);
        if (quantity && /[\p{L}]/u.test(name) && !/[:/]\d/.test(name))
            items.push({name:name.trim(),quantity,amount});
    }
    const sum = list => list.reduce((s,i)=>s+i.amount,0);
    // Treat a lone amount as a unit price only when that exactly reconciles
    // the printed subtotal and there is a unique candidate.
    const difference = printedBase - sum(items);
    if (difference > 0) {
        const candidates = items.filter(i=>(i.quantity-1)*i.amount===difference);
        if (candidates.length===1) candidates[0].amount += difference;
    }
    const matches = (list,t,s,d,p) => p != null && [0,t].includes(p-sum(list)-s+d-rounding);
    if (model?.items?.length && !(printedBase && sum(items) === printedBase && matches(items,tax,service,discount,printed))) {
        const proposed = model.items.map(i=>({name:i.name.trim(),quantity:i.quantity,amount:cents(i.amount)}));
        const read = (s,fallback) => values.has(cents(s)) ? cents(s) : fallback;
        const t=tax || read(model.tax,0), s=service || read(model.service,0);
        const p=printed ?? read(model.total,null);
        if (proposed.every(i=>i.name && !subtotalLabel.test(i.name) && !totalLabel.test(i.name)
                && !paymentLabel.test(i.name) && dishValues.has(i.amount) && Number.isInteger(i.quantity) && i.quantity>0 && i.quantity<=999)
            && (!printedBase || sum(proposed) === printedBase)
            && (matches(proposed,t,s,discount,p) || (!matches(items,tax,service,discount,printed) && proposed.length>=items.length))) {
            items=proposed; tax=t; service=s; printed=p; usedAI=true;
        }
    }
    const base = sum(items);
    // An identifier or an OCR decimal error cannot be an applicable coupon.
    if (discount > base) discount = 0;
    const withoutTax = base+(service || rateCharge(base,serviceRates))-discount+rounding;
    const included = (tax>0 || taxRates.length>0) && (printed === withoutTax ||
        (printed !== withoutTax+(tax || rateCharge(base,taxRates)) && (isIncluded || (usedAI && model.included === true))));
    const denominator = printedBase || base;
    function infer(rates, amount) {
        if (!amount || !denominator) return false;
        rates.push(Math.round(amount * 1000000 / denominator));
        return true;
    }
    const taxInferred = infer(taxRates, taxRates.length ? unratedTax : tax);
    const serviceInferred = infer(serviceRates, serviceRates.length ? unratedService : service);
    return {items,symbol,tax,service,taxRates,serviceRates,taxInferred,serviceInferred,discount,rounding,printed,included,usedAI};
}

if (typeof module !== 'undefined') module.exports = {parseReceipt, split, receiptLines};
