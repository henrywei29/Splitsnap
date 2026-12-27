const test = require('node:test');
const assert = require('node:assert/strict');
const {parseReceipt, split} = require('../SplitSnap/Receipt.js');

const sushi = [
    'SST ID : A00-0000-123456', 'Table: A1 PAX: 2', 'Bill No.: 001-1234',
    'Chawanmushi 1 RMG. 42','Tempura (S) 1 RM15.85','Yakiniku Don 1 RM15.85',
    'Jo Unagi Sushi 1 RMIO. 19','Ocha 2 3, 02','Sub-Total RM51 .33',
    '6% Gov Service Tax RM3,08','Total RM54.41','Rounding -RMO.OI','Total after Rounding RM54.40'
].join('\n');
test('RM prices split at decimal marks stay with their quantity column',()=>{
    const r=parseReceipt(sushi);
    assert.deepEqual(r.items.map(i=>[i.name,i.quantity,i.amount]),[
        ['Chawanmushi',1,642],['Tempura (S)',1,1585],['Yakiniku Don',1,1585],
        ['Jo Unagi Sushi',1,1019],['Ocha',2,302]
    ]);
    assert.equal(r.symbol,'RM');
    assert.equal(split(r,[1,1,1,1,2]).subtotal,5133);
});
test('government service tax is tax once, registration numbers are never fees',()=>{
    const r=parseReceipt(sushi);
    assert.deepEqual(r.taxRates,[60000]);
    assert.equal(r.tax,308);
    assert.deepEqual(r.serviceRates,[]);
    assert.equal(r.taxInferred,false);
    assert.equal(r.included,false);
    assert.equal(split(r,[0,0,0,0,1]).total,160);
    const s=parseReceipt('SST ID: B12-3456-789\nMeal RM20.00\nSub-Total RM20.00\n6 % Gov. Service Tax\nRM1.20\nTotal RM21.20');
    assert.equal(s.tax,120);
    assert.deepEqual(s.taxRates,[60000]);
});
test('apply printed cash rounding once, only when every serving is selected',()=>{
    const r=parseReceipt(sushi);
    assert.equal(r.printed,5440);
    const all=split(r,[1,1,1,1,2]);
    assert.equal(all.rounding,-1);
    assert.equal(all.total,5440);
    assert.equal(split(r,[1,1,1,1,1]).total,5281);
    assert.equal(split(r,[0,0,0,0,0]).total,0);
    const up=parseReceipt('Tea RM3.03\nTotal RM3.03\nRounding RM0.02\nTotal after Rounding RM3.05');
    assert.equal(split(up,[1]).total,305);
    assert.equal(split(parseReceipt('Tea RM3.03\nRounding -RM3.00\nTotal RM0.03'),[1]).total,303);
});
test('a balanced RM receipt keeps the printed quantities when AI drops one',()=>{
    const r=parseReceipt('Tea 2 RM3.02\nSubtotal RM3.02\nTotal RM3.02',
        {items:[{name:'Tea',quantity:1,amount:'3.02'}],total:'3.02'});
    assert.equal(r.items[0].quantity,2);
});
test('slightly tilted RM prices and quantities stay on their dish rows',()=>{
    const {receiptLines}=require('../SplitSnap/Receipt.js');
    const boxes=[['Egg','1','RMG. 42'],['Tea','2','RM3, 02']].flatMap((row,i)=>
        row.map((text,j)=>({text,x:[10,400,460][j],y:30+i*36-[0,10,14][j],h:24})));
    const r=parseReceipt(receiptLines(boxes).join('\n'));
    assert.deepEqual(r.items,[{name:'Egg',quantity:1,amount:642},{name:'Tea',quantity:2,amount:302}]);
});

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

test('subtotal closes the item list but keeps taxes, discount and final total',()=>{
    const r=parseReceipt('Soup 10.00\nSub-Total\n10.00\nSST 6% 0.60\nService 10% 1.00\nDiscount -0.50\nRounding 0.00\nTotal 11.10\nQR 11.10\nChange 0.00\nThank You and Please Come Again! 0.00');
    assert.deepEqual(r.items.map(i=>i.name),['Soup']);
    assert.equal(r.printed,1110);
    assert.equal(split(r,[1]).total,1110);
});
test('model cannot turn footer prices or payment text into dishes',()=>{
    const r=parseReceipt('Noodles 10.00\nTea 2.00\nSubtotal 12.00\nTotal 12.00\nQR 12.00\nThank You 0.00',
        {items:[{name:'QR',quantity:1,amount:'12.00'},{name:'Thank You',quantity:1,amount:'0.00'}]});
    assert.deepEqual(r.items.map(i=>i.name),['Noodles','Tea']);
    assert.equal(r.usedAI,false);
});
test('missing extended price is recoverable only if quantity times unit agrees with subtotal',()=>{
    const r=parseReceipt('4x Rice 2.20\n1x Pork 9.80\nSubtotal 18.60\nTotal 18.60');
    assert.equal(r.items[0].amount,880);
    assert.equal(split(r,[1,0]).total,220);
    const normal=parseReceipt('4x Rice 8.80\n1x Pork 9.80\nSubtotal 18.60');
    assert.equal(normal.items[0].amount,880);
});
test('curved bilingual receipt pairs offset unit and price columns and keeps repeated prices',()=>{
    const {receiptLines}=require('../SplitSnap/Receipt.js');
    const boxes=[];
    const add=(x,y,text)=>boxes.push({x,y,text,h:26});
    add(290,300,'Item'); add(600,315,'U.P (RM)'); add(745,295,'Price (RM)');
    const dishes=['4x Fragrant Rice','lx Signature Stir-fried','1x Stir-Fried Broccoli',
        '1x Tomato Scrambled Eggs','1x Pineapple Sweet &','1x ChongQing Spicy',
        '1x Shredded Cabbage','1x Tea-Smoked Goose with','1x Boiled Fish with'];
    const prices=['8.80','9.80','6.10','5.80','10.30','9.80','6.80','9.50','16.80'];
    dishes.forEach((name,i)=>{
        add(290,380+94*i,name);
        add(650,370+94*i,i===0?'2.20':prices[i]);
        add(810,[347,449,551,649,750,850,949,1046,1145][i],prices[i]);
    });
    add(290,411,'香米饭'); add(290,505,'Pork 农家小炒肉'); add(290,790,'Sour Chicken');
    add(290,1160,'Green Sichuan'); add(290,1190,'Peppercorns');
    add(630,1252,'Subtotal'); add(810,1276,'83.70'); add(630,1285,'Rounding');
    add(810,1309,'0.00'); add(630,1318,'Total'); add(810,1340,'83.70');
    add(630,1350,'QR'); add(810,1371,'83.70'); add(630,1380,'Change');
    add(810,1402,'0.00'); add(360,1418,'Thank You');
    const lines=receiptLines(boxes.reverse());
    const r=parseReceipt(lines.join('\n'));
    assert.deepEqual(r.items.map(i=>i.amount),[880,980,610,580,1030,980,680,950,1680]);
    assert.match(r.items[1].name,/Signature Stir-fried Pork/);
    assert.match(r.items[8].name,/Green Sichuan Peppercorns/);
    assert.equal(r.printed,8370);
    assert.equal(split(r,r.items.map(i=>i.quantity)).total,8370);
});
test('model cannot replace valid local dishes with a subtotal or a partial result',()=>{
    const r=parseReceipt('4x Rice 2.20 8.80\n1x Pork 9.80\nSubtotal 18.60\nQR 18.60',
        {items:[{name:'Dinner',quantity:1,amount:'18.60'},{name:'Rice',quantity:4,amount:'2.20'}]});
    assert.deepEqual(r.items.map(i=>i.amount),[880,980]);
});
test('a dashed invoice reference is not a discount and the four selected dishes are 32.40',()=>{
    const r=parseReceipt('Invoice : #4-00031415\nItem U.P (RM) Price (RM)\n4x Rice 2.20 8.80\n1x Pork 9.80\n1x Broccoli 6.10\n1x Eggs 5.80\n1x Chicken 10.30\n1x Spicy Chicken 9.80\n1x Cabbage 6.80\n1x Goose 9.50\n1x Fish 16.80\nSubtotal 83.70\nRounding 0.00\nTotal 83.70\nQR 83.70\nChange 0.00');
    assert.equal(r.discount,0);
    assert.equal(split(r,[0,0,0,1,1,0,1,1,0]).total,3240);
    assert.equal(split(r,[4,1,1,1,1,1,1,1,1]).total,8370);
});
test('ignore implausible or unsupported OCR and model discounts',()=>{
    const r=parseReceipt('Receipt #1-98765\nLunch 20.00\nSubtotal 20.00\nDiscount -350.00\nTotal 20.00',
       {items:[{name:'Lunch',quantity:1,amount:'20.00'}],discount:'98765'});
    assert.equal(r.discount,0);
    assert.equal(split(r,[1]).total,2000);
    const t=parseReceipt('Rice 5.00\nTea 5.00\nSubtotal 10.00\nTotal 10.00',
        {items:[{name:'Rice',quantity:1,amount:'5.00'},{name:'Tea',quantity:1,amount:'5.00'}],discount:'5.00'});
    assert.equal(t.discount,0);
});
test('a valid printed discount still reduces the selection',()=>{
    const r=parseReceipt('Lunch 20.00\nSubtotal 20.00\nDiscount -2.00\nTotal 18.00');
    assert.equal(split(r,[1]).total,1800);
});
test('plain receipts keep non-quantity rows and ordinary payment lines never become dishes',()=>{
    const {receiptLines}=require('../SplitSnap/Receipt.js');
    const rows=['1x Tea 3.00','Soup 12.00','1x Eggs 5.00','Total 20.00','QR 20.00'];
    const r=parseReceipt(receiptLines(rows.map((text,i)=>({x:12,y:i*30,h:14,text}))).join('\n'));
    assert.deepEqual(r.items.map(i=>i.name),['Tea','Soup','Eggs']);
});
test('a missed quantity marker on a wrapped dish cannot merge it into the previous dish',()=>{
    const {receiptLines}=require('../SplitSnap/Receipt.js');
    const boxes = [[10,5,'Item'],[220,5,'U.P (RM)'],[320,5,'Price (RM)'],
        [10,50,'4x Rice'],[220,46,'2.20'],[320,36,'8.80'],
        [10,112,'Signature Stir-fried'],[10,134,'Pork'],[220,105,'9.80'],[320,95,'9.80'],
        [10,172,'1x Spicy Chicken'],[220,171,'9.80'],[320,170,'9.80'],
        [210,233,'Subtotal'],[320,238,'28.40']].map(([x,y,text])=>({x,y,h:15,text}));
    const r=parseReceipt(receiptLines(boxes).join('\n'));
    assert.deepEqual(r.items.map(i=>i.amount),[880,980,980]);
    assert.equal(r.items[1].name,'Signature Stir-fried Pork');
});
