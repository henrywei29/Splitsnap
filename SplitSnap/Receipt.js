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
    return {lines, subtotal, tax, service, discount, total:subtotal + combined - discount};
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

function parseReceipt(source, model) {
    const text = source.normalize('NFKC');
    const symbol = (text.match(/(?:US\$|HK\$|S\$|NT\$|[$€£¥₩₹฿]|\b(?:RM|MYR|USD|CNY|JPY|SGD|EUR|HKD|KRW|AUD|GBP)(?=\b|\d))/i)||[''])[0].toUpperCase();
    const money = /(?:US\$|HK\$|S\$|NT\$|\b(?:RM|MYR|USD|CNY|JPY|SGD|EUR|HKD|KRW|AUD|GBP)(?=\b|\d)|[$€£¥₩₹฿])\s*|[元円원]\s*$/gi;
    const taxLabel = /^(?:(?:incl(?:uded)?\.?|excl\.?|sales|service|state|local|total)\s*)?(?:tax(?:es)?|sst|gst|vat|iva|tva|mwst|hst|pst|qst)(?=\b|\d)|^(?:含税|含稅|税|稅|消费税|消費税|内税|부가세)/i;
    const isIncluded = /(?:incl(?:uded)?\.?\s*(?:tax|gst|vat|sst)|(?:tax|gst|vat|sst)\s*incl|含税|含稅|税込|内税|TTC\b)/i.test(text);
    const values = new Set();
    const taxRates = [], serviceRates = [];
    let printedBase = 0, unratedTax = 0, unratedService = 0;
    let items = [], tax = 0, service = 0, discount = 0, printed = null, usedAI = false;
    for (const raw of text.split(/\n/)) {
        let row = raw.replace(money,'').trim();
        const serviceLabel = /^(?:service|svc|s\/c|tip\b|gratuity|服务费|服務費|小费|小費|サービス料|봉사료|propina)/i;
        const label = row.replace(/^\d+(?:[.,]\d+)?\s*%\s*/, '');
        const taxRow = taxLabel.test(label) || /^(?:city|county|municipal|federal|provincial)\s+tax\b/i.test(label);
        const serviceRow = !taxRow && serviceLabel.test(label);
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
        if (/^(?:sub[\s-]?total|小计|小計|合計前|商品合计|sous-total|중간합계)/i.test(name)) {
            printedBase = amount;
            continue;
        }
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
        if (/^(?:discount|promo|coupon|优惠|折扣|折讓|折扣券|値引|rabais|remise|descuento|할인)/i.test(name) || name.endsWith('-')) { discount += amount; continue; }
        if (/^(?:(?:grand|net|amount|balance|bill|final)\s*)?(?:total\b|due\b|合计|合計|应付|應付|实付|實付|总计|總計|总额|總額|gesamt|합계|총액)/i.test(name)) { printed = amount; continue; }
        if (/^(?:cash|card|change|paid|visa|mastercard|payment|tender|receipt|order|table|date|time|tel|phone|invoice|rounding|balance|qty|no\.|现金|現金|找零|支付|收款|单号|日期|电话|数量|お預り|お釣り|現金)/i.test(name)) continue;
        if (!/[.,]\d{1,2}$/.test(last[1]) && !symbol && !/[元円원\u3400-\u9fff]/.test(raw)) continue;
        name = name.replace(/\s+@?\s*\d+[.,]\d{1,2}\s*$/,'').trim();
        const columns = name.match(/\s+(\d{1,3})(?:份|杯|个|個)?\s+(\d+)$/);
        if (columns && Number(columns[1]) * cents(columns[2]) === amount)
            name = name.slice(0,name.lastIndexOf(' ')).trim();
        const prefix = name.match(/^(\d{1,3})(?:\s*[x×*]\s*|\s+)/i);
        const suffix = name.match(/(?:\s*[x×*]\s*|\s+)(\d{1,3})\s*(?:份|杯|个|個)?$/i);
        const quantity = Number(prefix?.[1] || suffix?.[1] || 1);
        if (prefix) name = name.slice(prefix[0].length);
        else if (suffix) name = name.slice(0,suffix.index);
        if (quantity && /[\p{L}]/u.test(name) && !/[:/]\d/.test(name))
            items.push({name:name.trim(),quantity,amount});
    }
    const sum = list => list.reduce((s,i)=>s+i.amount,0);
    const matches = (list,t,s,d,p) => p != null && [0,t].includes(p-sum(list)-s+d);
    if (model?.items?.length) {
        const proposed = model.items.map(i=>({name:i.name.trim(),quantity:i.quantity,amount:cents(i.amount)}));
        const read = (s,fallback) => values.has(cents(s)) ? cents(s) : fallback;
        const t=tax || read(model.tax,0), s=service || read(model.service,0), d=read(model.discount,discount);
        const p=printed ?? read(model.total,null);
        if (proposed.every(i=>i.name && values.has(i.amount) && Number.isInteger(i.quantity) && i.quantity>0 && i.quantity<=999)
            && (matches(proposed,t,s,d,p) || (!matches(items,tax,service,discount,printed) && proposed.length>=items.length))) {
            items=proposed; tax=t; service=s; discount=d; printed=p; usedAI=true;
        }
    }
    const base = sum(items);
    const withoutTax = base+(service || rateCharge(base,serviceRates))-discount;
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
    return {items,symbol,tax,service,taxRates,serviceRates,taxInferred,serviceInferred,discount,printed,included,usedAI};
}

if (typeof module !== 'undefined') module.exports = {parseReceipt, split};
