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

const subtotalLabel = /^(?:sub[\s._-]*t[o0]ta[l1i]|subttl\b|sttl\b|net sales|jumlah kecil|小计|小計|合計前|商品合计|sous-total|중간합계)/i;
const totalLabel = /^(?:(?:grand|nett?|amount|balance|bill|final|rounded|eat[ -]?in|dine[ -]?in|take[ -]?out|take[ -]?away|other)\s*)?(?:total\b(?!\s+(?:tax|gst|sst|vat|disc|paid|qty|quantity|item|saving|change|kembali|includes))|ttl\b|due\b|jumlah\b(?!\s+item)|合计|合計|应付|應付|实付|實付|总计|總計|总额|總額|gesamt|합계|총액)/i;
const paymentLabel = /^(?:qr\b|duitnow\b|round(?:ing)?\b|pembundaran|change\b|thank\s*you\b|paid\b|payment\b|tender\b|tunai\b|baki\b|kembali|terima kasih|找零|支付|收款|お釣り)/i;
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
    if (anchors.length < 2 || anchors.every(b=>/^(?:\d+|[il|])\s*x\s*(?:$|[@\d]|(?:SR|ZRL?)\b)/i.test(b.text)))
        return ordinary(sorted);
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

// POS printers may put the name above a separate quantity / unit / amount row.
function tableRows(text, money) {
    const rows = text.split('\n').map(line=>line.trim());
    const header = rows.findIndex(s=>!/\d/.test(s) &&
        /\b(?:qty|quantity|item|descriptions?|desc|keterangan|kuantiti)\b/i.test(s) &&
        /\b(?:price|total|amount|amt|harga|jumlah|u[./]p)\b/i.test(s) && !/^(?:sub|total|gst|sst|tax)/i.test(s));
    const numbered = header>=0 && /^bil\b/i.test(rows[header]);
    const netSales = header>=0 && /\bISS\s+EXC\s+D\s+SALE\b/i.test(rows[header]);
    const quantityTable = header>=0 && /\b(?:qty|quantity|kuantiti)\b/i.test(rows[header]);
    const result = [];
    for (let i=header+1; i<rows.length; i++) {
        let line = rows[i].replace(/(\b(?:RM|MYR|USD|SGD)|[$€£¥₩])\s*(\d+)$/i,'$1$2.00')
            .replace(money,'').trim().replace(/(\d)\s*(?:SR(?:-0)?|ZRL?|ST|NS|SF|[STZ])\*?$/i,'$1')
            .replace(/^\d+\s+(?=(?:sub[ -]?)?total\b)/i,'').replace(/^\*+\s*(?=total)/i,'')
            .replace(/^nett?\s+amt\b/i,'Net Total').replace(/^(\d+)\s+(?:pcs?|glass|btl)\s+@/i,'$1 x ')
            .replace(/^[il|]\s*x\s+(?=(?:SR|ZRL?|\d))/i,'1x ')
            .replace(/\b(\d{1,3})\s*x\s+(?:SR|ZRL?)\s+(?=\d+[.,]\d+\s+\d+[.,]\d+$)/i,'$1 ')
            .replace(/^\d{5,}\s+(?=\p{L})/u,'').replace(/^(?:item|qty):?\s*\d+\s+(?=total|round)/i,'');
        if (numbered) line = line.replace(/^\d+\.?\s+/,'');
        if (netSales) {
            if (/^total\s+\d+%\s+supplies/i.test(line)) continue;
            line = line.replace(/^(.+?)\s+\d+[.,]\d+\s+\d+\s+\d+\s+\d+\s+(\d+)\s+(\d+[.,]\d+)$/,'$2x $1 $3');
        }
        const prev = result[result.length-1];
        // A narrow quantity column sometimes disappears completely. Only use
        // exact unit/extended ratios in a quantity table with no printed count.
        const pair = quantityTable && line.match(/^(?:(.+?)\s+)?(\d+[.,]\d{2})\s+(\d+[.,]\d{2})$/);
        if (pair && !totalLabel.test(line) && !subtotalLabel.test(line)) {
            const qty = cents(pair[3])/cents(pair[2]);
            if (Number.isInteger(qty) && qty>0 && qty<=999) {
                if (!pair[1]) line = qty+' x '+line;
                else if (/^\p{L}/u.test(pair[1]) && !/\d$/.test(pair[1]) && !quantityMark.test(pair[1]) &&
                         !/^(?:tax|gst|sst|service|discount|cash|change|round|payment)\b/i.test(pair[1]))
                    line = qty+'x '+pair[1]+' '+pair[3];
            }
        }
        const barcode = line.match(/^[A-Z]*\d{5,}\s+(?:\d+[.,]\d+)?\s*[*×x](\d{1,3})\s+(\d+[.,]\d{2})$/i);
        if (barcode && prev && /\p{L}/u.test(prev)) {
            result.pop();
            line = barcode[1]+'x '+prev.replace(/\s+@\s*\d+[.,]\d+$/,'')+' '+barcode[2];
        }
        // Some tills print SKU, quantity, pre/post-tax unit prices and extended price
        // together. The product name is on its own line.
        const sku = line.match(/^(?:\d{3,}|[A-Z]+\d+)\s+(\d{1,3})\s+(?:\d+[.,]\d{2}\s+){1,2}(\d+[.,]\d{2})$/i);
        if (sku) {
            const above = prev?.match(/^(.+?)\s+@\s*\d+[.,]\d+$/);
            const next = rows[i+1] || '';
            if (above) {
                result.pop();
                line = sku[1]+'x '+above[1]+' '+sku[2];
            } else if (/\p{L}/u.test(next) && !/^(?:total|sub|gst|tax|cash|round|disc|payment)/i.test(next)
                       && !/\d+[.,]\d{2}\s*(?:SR)?$/i.test(next)) {
                line = sku[1]+'x '+rows[++i].replace(/^SR:\s*/i,'')+' '+sku[2];
            }
        }
        const below = line.match(/^(\d{1,3})\s+(?:\*?\d{3,}[A-Z]?\s+)?(\d+[.,]\d{2})$/i);
        if (below && /^qty\b/i.test(rows[header]) && /^\p{L}/u.test(rows[i+1] || '') &&
            !/^(?:sub|total|tax|gst|cash|disc|service|round)/i.test(rows[i+1]) && !/\d/.test(rows[i+1])) {
            line = below[1]+'x '+rows[++i]+' '+below[2];
        }
        if (prev && /\p{L}/u.test(prev) && !/\d[.,]\d{2,}$/.test(prev) &&
            !/^(?:total|sub|gst|tax|sst|service|discount|cash|round|change|invoice|date|tel|table)\b/i.test(prev)) {
            const cols = line.match(/^(\d{1,3})(?:\s*[x×]\s*|\s+)@?\s*([\d.,]+)(?:\s+[\d.,]+)?\s+([\d.,]+)$/i);
            const reversed = line.match(/^([\d.,]+)\s+[x×]?(\d{1,3})\s+([\d.,]+)$/i);
            const qty = cols?.[1] || reversed?.[2];
            const price = cols?.[3] || reversed?.[3];
            if (qty && /[.,]\d{2,3}$/.test(price)) {
                const name = prev.replace(/^(?:SR\s+)?I?\d{3,}[a-z]?[\s-]+/i,'').replace(/\s+SR$/i,'');
                result.pop();
                line = qty+'x '+name+' '+price;
            }
        }
        result.push(line);
    }
    return result;
}

function parseReceipt(source, model) {
    const text = normalizePrices(source);
    const symbol = (text.match(/(?:US\$|HK\$|S\$|NT\$|[$€£¥₩₹฿]|\b(?:RM|MYR|USD|CNY|JPY|SGD|EUR|HKD|KRW|AUD|GBP)(?=\b|\d))/i)||[''])[0].toUpperCase();
    const money = /(?:US\$|HK\$|S\$|NT\$|\bRp\.?(?=\s*\d)|\b(?:RM|MYR|USD|CNY|JPY|SGD|EUR|HKD|KRW|AUD|GBP)(?=\b|\d)|[$€£¥₩₹฿])\s*|[元円원]\s*$/gi;
    const taxLabel = /^(?:(?:incl(?:uded)?\.?|excl\.?|sales|service|state|local|total)\s*)?(?:tax(?:es)?|sst|gst|vat|iva|tva|mwst|hst|pst|qst)(?=\b|\d)|^(?:含税|含稅|税|稅|消费税|消費税|内税|부가세)/i;
    const isIncluded = /(?:incl(?:uded|usive)?\.?\s*(?:of\s+)?@?\s*(?:tax|gst|vat|sst)|(?:tax|gst|vat|sst)(?:\s*@?\d+(?:[.,]\d+)?%)?\s*incl|含税|含稅|税込|内税|TTC\b)/i.test(text);
    const values = new Set(), dishValues = new Set();
    let inSummary = false;
    const taxRates = [], serviceRates = [];
    let printedBase = 0, unratedTax = 0, unratedService = 0, rounding = 0;
    let items = [], tax = 0, service = 0, discount = 0, printed = null, usedAI = false;
    const rows = tableRows(text,money);
    const integerPrices = rows.some(line=>(totalLabel.test(line) || subtotalLabel.test(line)) && /\s\d+$/.test(line));
    const cashSettlement = rows.some(line=>/^(?:cash|tunai)\b/i.test(line)) && rows.some(line=>/^(?:your )?(?:change|baki)\b/i.test(line));
    for (let index=0; index<rows.length; index++) {
        const raw = rows[index];
        let row = raw;
        if (/^(?:gst|sst|tax)\s*(?:summary|analysis)/i.test(row)) {
            // A single inclusive tax breakdown may be the only place showing the rate.
            const detail = rows[index+1]?.match(/^SR\s*[@=]?\s*(\d+(?:[.,]\d+)?)\s*%\s+([\d.,]+)\s+([\d.,]+)$/i);
            if (detail && !tax && !taxRates.length && printed && cents(detail[2])+cents(detail[3])+rounding === printed) {
                const rate = Math.round(Number(detail[1].replace(',','.'))*10000);
                if (rate<=1000000) { taxRates.push(rate); tax = cents(detail[3]); }
            }
            break;
        }
        if (/^(?:discount summary|gst taxable amt|tax code\b|summary\b|thank\s*you|terima kasih)/i.test(row)) break;
        if (/^(?:total\s+(?:paid|qty|quantity|item|saving|change|kembali)|items?\b|jumlah item|gst tax amt|taxable amount|gst reg|gst no|gst id|tax invoice|payment type|inv\b|ord\b|no\b|chk\b|tbl\d|printed\b|dine in\b(?!\s+total)|lot\b|fax|mobile|terminal|cashier)/i.test(row)) continue;
        const serviceLabel = /^(?:service|svc|srv|sv\s+charge|serv\.|caj perkhidmatan|s\/c|tip\b|gratuity|服务费|服務費|小费|小費|サービス料|봉사료|propina)/i;
        const label = row.replace(/^\d+(?:[.,]\d+)?\s*%\s*/, '').replace(/^(?:gov(?:t|ernment)?\.?)\s+/i,'');
        if (/^(?:(?:sst|gst|vat|tax)\s*(?:id|reg|no|number)|bill\s*no|pax|lot\s*no)\b/i.test(label)) continue;
        const taxRow = taxLabel.test(label) || /^(?:(?:city|county|municipal|federal|provincial)\s+tax\b|total includes\b.*(?:gst|sst|tax)|cukai\b|pajak\b|pb-?1\b|p\.rest\b)/i.test(label);
        const serviceRow = !taxRow && serviceLabel.test(label);
        const subtotal = subtotalLabel.test(label);
        const total = totalLabel.test(label) && (items.length>0 || /\d[.,]\d{2}/.test(label));
        if (subtotal || total || paymentLabel.test(label) || taxRow || serviceRow) {
            if (subtotal || total || paymentLabel.test(label)) inSummary = true;
            const next = rows[index+1] || '';
            if (!/\d[.,]\d{2}/.test(row) && /^\d+[.,]\d{2}$/.test(next)) {
                row += ' '+next;
                index++;
            }
        }
        const rated = row.includes('%');
        if (taxRow && (/^total\s+(?:tax|gst|sst)/i.test(label) || /included in total/i.test(label)) && (tax || taxRates.length)) continue;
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
        if (/^(?:round(?:ing)?\b|pembundaran)/i.test(name)) {
            if (amount < 100) rounding = /[-−–]/.test(row) ? -amount : amount;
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
        if (/^(?:(?:less\s+)?disc(?:ount)?\b|diskaun|promo|coupon|优惠|折扣|折讓|折扣券|値引|rabais|remise|descuento|할인)/i.test(name)) { discount += amount; continue; }
        if (name.endsWith('-')) continue;
        if (totalLabel.test(name)) {
            const rate = name.match(/(?:incl.*?|with\s+|@\s*)(?:GST|SST|tax)\s*@?\s*(\d+(?:[.,]\d+)?)\s*%/i);
            if (rate && !taxRates.length && !tax && Number(rate[1].replace(',','.'))<=100)
                taxRates.push(Math.round(Number(rate[1].replace(',','.'))*10000));
            // Vision can drop the cents from an oversized final price.
            if (/after\s+rounding/i.test(name) && printed != null && rounding && amount%100 === 0
                && Math.floor((printed+rounding)/100)*100 === amount) printed += rounding;
            else printed = amount;
            continue;
        }
        if (inSummary) continue;
        if (/^(?:cash|card|change|paid|visa|mastercard|payment|tender|rounding|balance|qty|现金|現金|找零|支付|收款|数量|お預り|お釣り|現金)/i.test(name)) continue;
        if (!/[.,]\d{1,3}$/.test(last[1]) && !integerPrices && !/[\u3400-\u9fff]/.test(raw)
            && !/^\d+\s*[x×](?!\d)/i.test(name) && !/^\d{1,3}\s+\p{L}.*\s\d{4,6}$/u.test(raw)) continue;
        const previous = items[items.length-1];
        if (previous && name.endsWith('@') && !/^\d/.test(name) && previous.amount === amount*previous.quantity) {
            previous.name += ' '+name.slice(0,-1).trim();
            continue;
        }
        name = name.replace(/\s+@?\s*\d+[.,]\d{1,4}\s*$/,'').trim()
            .replace(/\s+(?:SR|ZRL?)\s+(\d{1,3})$/i,' $1').replace(/^(\d+\s*x\s+)(?:SR|ZRL?)\s+/i,'$1');
        const columns = name.match(/\s+(\d{1,3})(?:份|杯|个|個)?\s+(\d+)$/);
        if (columns && Number(columns[1]) * cents(columns[2]) === amount)
            name = name.slice(0,name.lastIndexOf(' ')).trim();
        name = name.replace(/^[il|]\s*[x×*]/i, '1x');
        const prefix = name.match(/^(\d{1,3})(?:\s*[x×*](?!\d)\s*|\s+)/i);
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
    // A few tills print a subtotal and then only the tender and change.
    if (printed == null && printedBase === base && cashSettlement && /gst tax amt/i.test(text)) printed = printedBase;
    // An identifier or an OCR decimal error cannot be an applicable coupon.
    if (discount > base) discount = 0;
    const withoutTax = base+(service || rateCharge(base,serviceRates))-discount+rounding;
    const included = (tax>0 || taxRates.length>0) && (printed === withoutTax ||
        (printed !== withoutTax+(tax || rateCharge(base,taxRates)) && (isIncluded || (usedAI && model.included === true))));
    const denominator = printedBase || base;
    function infer(rates, amount) {
        if (!amount || !denominator) return false;
        if (amount>denominator) return false;
        rates.push(Math.round(amount * 1000000 / denominator));
        return true;
    }
    const taxInferred = infer(taxRates, taxRates.length ? unratedTax : tax);
    const serviceInferred = infer(serviceRates, serviceRates.length ? unratedService : service);
    return {items,symbol,tax,service,taxRates,serviceRates,taxInferred,serviceInferred,discount,rounding,printed,included,usedAI};
}

if (typeof module !== 'undefined') module.exports = {parseReceipt, split, receiptLines};
