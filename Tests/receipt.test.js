const test = require('node:test');
const assert = require('node:assert/strict');
const {parseReceipt, split} = require('../SplitSnap/Receipt.js');

const cafe = '2 Iced tea 3.94 7.88\nBlueberry muffin 9.99\nLatte 5.25\nQuiche 10.99\nSubtotal 34.11\nTax 8.27% 2.82\nTip 18% 6.14\nTotal $43.07';
test('selection from reference, keeping the printed line total', () => {
    const r = parseReceipt(cafe);
    assert.deepEqual(r.items[0], {name:'Iced tea', quantity:2, amount:788});
    assert.equal(r.printed,4307);
    assert.deepEqual(split(r,[0,1,1,0]), {
        lines:[0,999,525,0], subtotal:1524, tax:126, service:274, discount:0, total:1924
    });
});
test('included tax is informational, never added twice', () => {
    const r = parseReceipt('炒饭 x2 ￥30.00\n凉茶 5.00\n含税 2.00\n合计 35.00');
    assert.equal(r.items.length,2);
    assert.equal(r.items[0].quantity,2);
    assert.equal(r.included,true);
    assert.equal(split(r,[1,0]).total,1500);
    assert.equal(split(r,[2,1]).tax,200);
});
test('recognize SST, service and discounts without adding payments', () => {
    const r = parseReceipt('Nasi lemak 2 10.00 20.00\nDiscount -2.00\nService Charge 10% 2.00\nSST 6% 1.20\nGrand Total RM 21.20\nCash 50.00\nChange 28.80');
    assert.equal(r.items.length,1);
    assert.equal(r.items[0].quantity,2);
    assert.equal(r.symbol,'RM');
    assert.equal(split(r,[1]).total,1060);
    assert.throws(()=>split(r,[3]));
});
test('tax included inferred by matching printed total, decimal comma', () => {
    const r = parseReceipt('1 × Soupe 12,50 €\nTVA 1,25 €\nTotal 12,50 €');
    assert.equal(r.included,true);
    assert.equal(r.items[0].amount,1250);
    assert.equal(r.symbol,'€');
});
test('model output must match real monetary values', () => {
    const r = parseReceipt('Pizza 11.00\nTotal 11.00',{items:[{name:'Pizza',quantity:1,amount:'19.00'}]});
    assert.equal(r.items[0].amount,1100);
    assert.equal(r.usedAI,false);
});
test('structured output can recover split OCR rows', () => {
    const r = parseReceipt('魚丸麵\n2\n18.00\n稅 1.00\n總計 19.00',{items:[{name:'魚丸麵',quantity:2,amount:'18.00'}],tax:'1.00',total:'19.00'});
    assert.equal(r.usedAI,true);
    assert.equal(split(r,[1]).total,950);
});
test('saving a selection never reduces quantities or changes future charges', () => {
    const r=parseReceipt('3 Soup 30.00\nTea 10.00\nTax 2.40\nService 4.00\nTotal 46.40');
    const first=split(r,[2,0]);
    assert.equal(first.tax,120);
    assert.equal(first.service,200);
    assert.equal(first.total,2320);
    assert.equal(split(r,[3,1]).total,4640);
    assert.deepEqual(split(r,[2,0]),first);
});
test('integer prices and explicit quantities without a currency symbol', () => {
    const r = parseReceipt('香辣鸡翅 2份 12 24\n米饭 3 2 6\n合计 30');
    assert.deepEqual(r.items,[{name:'香辣鸡翅',quantity:2,amount:2400},{name:'米饭',quantity:3,amount:600}]);
});
test('currency codes inside a name stay intact, receipt metadata is ignored', () => {
    const r = parseReceipt('Table 6\nFarm Fresh Milk RM 4.50\n2x Parmesan RM5.00 RM10.00\nTotal RM14.50');
    assert.deepEqual(r.items.map(i=>i.name),['Farm Fresh Milk','Parmesan']);
});
test('multiple taxes and service represented by combined model fields', () => {
    const r = parseReceipt('Soup 10.00\nState Tax 0.70\nLocal Tax 0.30\nService 2.00\nTip 1.00\nTotal 14.00',
        {items:[{name:'Soup',quantity:1,amount:'10.00'}],tax:'1.00',service:'3.00'});
    assert.equal(r.tax,100);
    assert.equal(r.service,300);
    assert.equal(split(r,[1]).total,1400);
});
test('malformed metadata does not manufacture tax amounts',()=>{
    const r = parseReceipt('Soda 3.00\nVAT 8%\nTotal 3.00');
    assert.equal(r.tax,0);
    assert.equal(r.items.length,1);
});
test('line amount precedes currency symbol and multi-byte units',()=>{
    const r = parseReceipt('元气水 2杯 5.00 10.00元\n合计 10.00元');
    assert.equal(r.items[0].name,'元气水');
    assert.equal(r.items[0].quantity,2);
});
test('20 at 6% is 21.20 regardless of bill total or previous choices', () => {
    const r = parseReceipt('Rice 20.00\nTea 10.00\nTax 6% 1.65\nTotal 31.65');
    assert.equal(split(r,[1,0]).total,2120);
});
test('sum all tax and service rates before multiplying, also without dollar amounts', () => {
    const r = parseReceipt('Rice 20.00\nTea 10.00\nSST 6%\nLocal Tax 2.5%\nService Charge 10%');
    const part = split(r,[1,0]);
    assert.equal(part.tax,170);
    assert.equal(part.service,200);
    assert.equal(part.total,2370);
});
test('two rates on one line, a decimal comma and a full-width percent sign', () => {
    const r = parseReceipt('Soup 20.00\nTax 6％ + 2,5 %');
    assert.equal(split(r,[1]).total,2170);
});
test('round only the combined charge on a tiny selection',()=>{
    const r = parseReceipt('Tea 0.05\nVAT 10%\nService Charge 10%');
    assert.equal(split(r,[1]).total,6);
});
test('included tax and added service do not compound',()=>{
    const r = parseReceipt('Rice 20.00\n含税 6% 1.13\n服务费 10% 2.00\n合计 22.00');
    assert.equal(split(r,[1]).total,2200);
});
test('round each selection independently even if it changes the grand sum by a cent',()=>{
    const r=parseReceipt('2 Tea 0.18\nTax 6% 0.01');
    assert.equal(split(r,[1]).total,10);
    assert.equal(split(r,[2]).total,19);
});

test('use printed subtotal to infer missing rate even if some rows were missed',()=>{
    const r=parseReceipt('Fish 20.00\nSubtotal 50.00\nTax 3.00\nService Charge 10% 5.00\nTotal 58.00');
    assert.equal(split(r,[1]).total,2320);
});
test('separate tax rates are added instead of using rounded printed amounts',()=>{
    const r=parseReceipt('Fish 20.00\nTea 10.00\nTax 6% 1.75\nTax 2% 0.58\nTotal 32.33');
    assert.equal(split(r,[1,0]).total,2160);
});
test('mix printed rates and amount-only rows without counting the tax summary twice',()=>{
    const r=parseReceipt('Rice 20.00\nTea 10.00\nState Tax 6% 1.80\nCity Tax 0.60\nTotal Tax 2.40\nService 10% 3.00\nTip 0.30\nTotal 35.70');
    assert.equal(r.tax,240);
    assert.equal(r.taxInferred,true);
    assert.equal(split(r,[1,0]).total,2380);
});
test('numbered taxes and no space before percent',()=>{
    const r=parseReceipt('Rice 20.00\nTax1 6%\nTax2 2%\nSST3%');
    assert.equal(split(r,[1]).total,2220);
});
