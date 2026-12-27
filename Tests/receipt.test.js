const test = require('node:test');
const assert = require('node:assert/strict');
const {parseReceipt, split} = require('../SplitSnap/Receipt.js');

const weighted = 'Name Quantity Price Amount\nSpicy Pot\n0.435 58.00 RM25.23\nSubtotal RM25.2\n3\n';
test('Vision rows preserve discount between two anchored dishes',()=>{
    const {receiptLines}=require('../SplitSnap/Receipt.js');
    const boxes=[['1x Tea','10.00'],['Item Discount','-2.00'],['1x Rice','8.00'],['Subtotal','16.00'],['Total','16.00']]
        .flatMap((row,i)=>row.map((text,j)=>({text,x:10+j*240,y:40+i*30,h:16})));
    const r=parseReceipt(receiptLines(boxes).join('\n'));
    assert.equal(split(r,[1,0]).discount,200);
    assert.equal(split(r,[0,1]).total,800);
});
test('discount before subtotal that is already in the item price',()=>{
    const r=parseReceipt('Tea 8.00\nItem Discount 2.00\nRice 10.00\nSubtotal 18.00\nTotal 18.00');
    assert.equal(split(r,[1,1]).total,1800);
});
test('voucher label, rate and saving printed across multiple lines',()=>{
    const r=parseReceipt('Tea 8.00\nSubtotal 8.00\n优惠Voucher\n5%\n-RM0.40\nTotal 7.60');
    assert.equal(split(r,[1]).total,760);
    assert.equal(r.discountRate,50000);
});
test('delivery receipt with stacked voucher, discount and inactive tax row',()=>{
    const r=parseReceipt('Meal RM50.10\nSubtotal RM50.10\nVoucher RM -14.00\nDiscount RM -10.02\nService Tax (6%) RM 0.00\nOrder total RM26.08');
    assert.equal(r.printed,2608);
    assert.equal(split(r,[1]).discount,2402);
    assert.equal(split(r,[1]).total,2608);
    assert.equal(split(r,[1]).tax,0);
});
test('discount plus delivery fee with a second service tax at zero',()=>{
    const r=parseReceipt('Meal RM 40.20\nSubtotal RM 40.20\nDelivery fee RM 2.99\nDiscount RM -4.02\nService Tax (6%) RM 2.41\nService Tax (8%) RM 0.00\nOrder total RM 41.58');
    assert.equal(r.printed,4158);
    assert.deepEqual(r.taxRates,[60000]);
    assert.equal(split(r,[1]).total,4158);
    assert.equal(split(r,[1]).service,299);
});
test('rate-only voucher with explicit zero saving does not take money off',()=>{
    assert.equal(split(parseReceipt('Cake 10.00\nSubtotal 10.00\nVoucher 10% 0.00'),[1]).total,1000);
});
test('two equal item and total discount lines should not double deduct',()=>{
    const r=parseReceipt('Toast 10.00\nItem Discount 1.00\nTea 8.00\nSubtotal 17.00\nDiscount 1.00\nTotal 17.00');
    assert.equal(split(r,[1,1]).total,1700);
});
test('row with zero discount followed by useful voucher',()=>{
    const r=parseReceipt('Tea 8.00\nSubtotal 8.00\nVoucher 0.00\nCoupon -1.00\nTotal 7.00');
    assert.equal(split(r,[1]).total,700);
});
test('promo under a quantity and barcode row, then stacked card discounts',()=>{
    const r=parseReceipt('3X 12345678 10.35SR\nNoodles @3.45\nITEM PROMO @2.89 -1.68\n1X 23456789 12.00SR\nFruit\nMEMBER DISC -2.00\n@10.00\nSTORE CARD DISC -0.50\n@9.50\nSUB-TOTAL 18.17\nTotal 18.17');
    assert.deepEqual(r.items.map(i=>i.name),['Noodles','Fruit']);
    assert.equal(split(r,[1,0]).total,289);
    assert.equal(split(r,[0,1]).total,950);
});
test('printed inline savings and weight rows',()=>{
    const r=parseReceipt('Rice\n1 X 11.50 (DISC: 1.60) 9.90 S\nPrawns\n1.36 X 55.00 74.80 Z\nSubtotal 84.70\nTotal 84.70');
    assert.equal(split(r,[1,0]).discount,160);
    assert.equal(split(r,[1,1]).total,8470);
    assert.deepEqual(r.items.map(i=>i.name),['Rice','Prawns']);
});
test('multibuy and negative promotion lines under items',()=>{
    const r=parseReceipt('Snack\n2PC @ 7.99 15.98 T\nSTAT-BUY 2@RM 13 -2.98\nTea 4.20 T\nSTAT-PROMO SPECIAL -0.70\nTotal 16.50');
    assert.equal(split(r,[2,0]).total,1300);
    assert.equal(split(r,[0,1]).total,350);
});
test('discount on GST exclusive unit price, do not count quantity summary',()=>{
    const r=parseReceipt('ITEM QTY RSP RSP AMOUNT\n123456 1 40.00 42.16 42.40\nSR: Meal\nTOT QTY: 1 42.16\n(EXCLUDED GST) SUB TOTAL : 40.00\nDISCOUNT : 4.00\nTOTAL GST : 2.16\nROUNDING : -0.01\nTOTAL : 38.15');
    assert.equal(r.items.length,1);
    assert.equal(split(r,[1]).total,3815);
});
test('weighed meal, wrapped subtotal and bilingual voucher count once',()=>{
    const r=parseReceipt(weighted+'优惠Voucher 5% -RM1.26\nTotal Accounts RM23.97\nReceivable\nQR code payment RM23.97');
    assert.deepEqual(r.items,[{name:'Spicy Pot',quantity:1,amount:2523}]);
    assert.equal(r.discountRate,50000);
    assert.equal(r.discount,126);
    assert.equal(split(r,[1]).total,2397);
    assert.equal(r.printed,2397);
});
test('damaged voucher label with signed price and split currency digits',()=>{
    const r=parseReceipt('Name Quant i ty price Amount\nSpicy Pot\n0.435 58.00 RM25.23\nSubtota I RM25,2\n3\n5% -RMI .26\nTotal Accounts\nReceivable\nQR code payment RM23,97');
    assert.equal(r.items[0].name,'Spicy Pot');
    assert.equal(split(r,[1]).total,2397);
});
test('split the bill if empty, otherwise the selected portions, distribute cents exactly',()=>{
    const r=parseReceipt('2x Tea RM10.00\nLunch RM15.23\nSubtotal RM25.23\nVoucher 5%\nTotal RM23.97');
    assert.equal(split(r,[0,0]).total,0);
    assert.deepEqual(split(r,[0,0],3).shares,[799,799,799]);
    assert.deepEqual(split(r,[2,1],2).shares,[1199,1198]);
    assert.deepEqual(split(r,[1,0],2).shares,[238,237]);
    assert.throws(()=>split(r,[1,1],0));
    assert.throws(()=>split(r,[1,1],2.5));
});
// Malaysian POS layouts adapted from SROIE and delivery receipts, using synthetic prices.
for(const label of ['Voucher RM -2.00','Baucar (2.00)','Diskaun 10%','Coupon 10.00%\nRM2.00-',
                     'Total Discount RM2.00','折扣券 -2.00','10% OFF','優惠券 RM2.00']){
    test('bill discount '+label.replace('\n',' '),()=>{
        const r=parseReceipt('Rice 8.00\nCurry 12.00\nSubtotal 20.00\n'+label+'\nTotal 18.00');
        assert.equal(split(r,[1,1]).total,1800);
        assert.equal(split(r,[1,0]).discount,80);
    });
}
test('per-item deductions do not leak to other items or repeat in the summary',()=>{
    const r=parseReceipt('2x Tea 10.00\nDiscount RM-2.00\nCake 10.00\nDiscount RM-1.00\nSubtotal 17.00\nTotal Discount 3.00\nTotal 17.00');
    assert.equal(split(r,[1,0]).discount,100);
    assert.equal(split(r,[0,1]).discount,100);
    assert.equal(split(r,[2,1]).total,1700);
});
test('stack a voucher on the remaining price after member discounts',()=>{
    const r=parseReceipt('Tea 10.00\nMember Discount -1.00\nCake 20.00\nSubtotal 29.00\nVoucher 10% -2.90\nTotal 26.10');
    assert.equal(split(r,[1,0]).total,810);
    assert.equal(split(r,[0,1]).total,1800);
    assert.equal(split(r,[1,1]).total,2610);
});
test('item promo uses final saving, ignores summary and voucher tender',()=>{
    const r=parseReceipt('Milk 15.56\nITEM PROMO @12.99 -2.57\nTea 7.00\nTotal 19.99\nVoucher payment 10.00\nCash 9.99\nDiscount summary\nDiscount 2.57');
    assert.equal(split(r,[1,0]).total,1299);
    assert.equal(split(r,[0,1]).total,700);
});
test('no repeat discount on a net price or zero percent',()=>{
    for(const d of ['Discount 7.20','DISCOUNT 0.00 %: 26.90','Voucher ID 1234']){
        const r=parseReceipt('Lunch 26.90\nSubtotal 26.90\n'+d+'\nTotal 26.90');
        assert.equal(split(r,[1]).total,2690);
    }
});
test('printed saving beats a restricted percentage and includes adjustment',()=>{
    const r=parseReceipt('Food 120.60\nSUB-TOTAL 120.60\nDISCOUNT 20.00 % 16.76\nADJUSTMENT 0.01\nTotal 103.85');
    assert.equal(split(r,[1]).discount,1676);
    assert.equal(split(r,[1]).total,10385);
});
test('editing item and bill rates recalculates from the latest prices',()=>{
    const r=parseReceipt('Tea 10.00\nItem Discount 10%\nRice 20.00\nSubtotal 29.00\nVoucher 5%');
    r.items[0].amount=2000;
    assert.equal(split(r,[1,1]).discount,390);
    assert.equal(split(r,[0,1]).discount,100);
});
test('apply SST on net when the printed tax is on discounted food',()=>{
    const r=parseReceipt('Lunch 30.00\nTea 10.00\nSubtotal 40.00\nDiscount 10% -4.00\nSST 6% 2.16\nTotal 38.16');
    assert.equal(split(r,[1,0]).tax,162);
    assert.equal(split(r,[1,1]).total,3816);
});

// Synthetic layouts based on Malaysian SROIE receipts and HASiL's restaurant examples.
// https://github.com/jsdnrs/ICDAR2019-SROIE
// https://www.hasil.gov.my/wp-content/uploads/lhdn-garis-panduan-spesifik-e-invois.pdf
const layouts = [
    ['MY name above quantity and a tax code before the price', [
        'Description Qty U.price Total TAX','Kopi','2 x SR 2.20 4.40','Take Away','lx ZRL 0.20 0.20',
        'TOTAL 4.60'
    ], [['Kopi',2,440],['Take Away',1,20]],460,[],[]],
    ['MY missing quantity between description and two prices', [
        'Description Qty U.price Total TAX','Cham (B)','2.20 4.40 SR','Take Away','0.20 0.40',
        'Total QTY: 4','Total (Excluding GST) 4.54','GST payable (6%): 0.26','TOTAL 4.80'
    ], [['Cham (B)',2,440],['Take Away',2,40]],480,[60000],[],true],
    ['MY missing quantity on one line does not overwrite explicit quantities', [
        'Description Qty U.price Total TAX','Coffee 2.50 7.50 SR','1x Milk Tea 3.00 3.00 SR',
        '1x Fruit 2.00 4.00 ZR','Total 14.50'
    ], [['Coffee',3,750],['Milk Tea',1,300],['Fruit',1,400]],1450,[],[]],
    ['MY reversed duplicate amounts without quantity', ['Item Qty Total','SR I12345-Fish','$5.50 $5.50',
        'Rice','$3.00 $3.00','Total Amount $8.50','GST $0.48','Nett Total $8.50'
    ], [['Fish',1,550],['Rice',1,300]],850,[56471],[],true],
    ['ID integer till with subtotal, tender and change', ['Soup 2 30000','Sub Total 30000','Tunai 40000','Kembalian 10000'],
        [['Soup',2,3000000]],null,[],[]],
    ['MY GST rate only in tax summary, no cash as a dish', [
        'QTY ITEM TOTAL (RM)','1 Coffee 10.60 SR','TOTAL 10.60','CASH 20.00','CHANGE 9.40',
        'GST SUMMARY AMOUNT TAX','SR @ 6% 10.00 0.60','TOTAL 10.00 0.60'
    ], [['Coffee',1,1060]],1060,[60000],[],true],
    ['MY currency before integer price and no printed total', ['Rice RM20','Tea RM5'],
        [['Rice',1,2000],['Tea',1,500]],null,[],[]],
    ['MY grocery barcode with unit times quantity', [
        'Mango','11111222 2.50*3 7.50 Z','Milk','33333555 3.50*1 3.50 S',
        'ITEM: 2 TOTAL WITH GST @ 6% 11.00','QTY: 4 ROUNDING 0.00','TOTAL SAVING: 0.00 TOTAL 11.00'
    ], [['Mango',3,750],['Milk',1,350]],1100,[60000],[],true],
    ['MY grocery fruit unit price and barcode quantity split', [
        'Fruit @2.50','12345678 *2 5.00 ZR','Water @1.00','FM78912 *1 1.00 SR',
        'QUANTITY : 3 UNITS','TOTAL SALES (INCL. GST @6%) RM6.00','NET TOTAL RM6.00'
    ], [['Fruit',2,500],['Water',1,100]],600,[60000],[],true],
    ['MY pack sizes are not ordered quantities', ['ITEM/DESC. QTY PRICE AMT.','5X8 500G (1X60)','5X8 500G 1 4.20 4.20',
        'TOTAL AMOUNT 4.20','CASH 5.00','GST @6% INCLUDED IN TOTAL 0.24'],[['5X8 500G',1,420]],420,[60000],[],true],
    ['MY mixed supplies continue past category totals', [
        'DESCRIPTION U.P ISS EXC D SALE AMT(RM)','Bun 2.50 5 3 0 2 5.00','TOTAL 0% SUPPLIES: 5.00',
        'Cake 3.00 1 0 0 1 3.00','TOTAL 6% SUPPLIES (EXCL. GST): 3.00','GST: 0.18',
        'TOTAL 6% SUPPLIES (INC. GST): 3.18','TOTAL PAYABLE: 8.18'
    ], [['Bun',2,500],['Cake',1,300]],818,[22500],[]],
    ['MY barcode, qty, before and after GST unit prices above item', [
        'ITEM QTY S/PRICE S/PRICE AMOUNT TAX','98765 2 5.00 5.30 10.60 SR','Chicken Pie',
        'TOTAL QTY: 2','TOTAL SALES (EXCLUDING GST) 10.00','TOTAL GST 0.60','TOTAL SALES (INCLUSIVE OF GST) 10.60'
    ], [['Chicken Pie',2,1060]],1060,[56604],[],true],
    ['MY glasses, pieces and SR-0', ['DESCRIPTION AMOUNT TX','001231 Orange juice','2 GLASS @ 4.00 8.00 SR-0',
        '001232 Garlic bread 2.50 SR-0','TOTAL RM INCLUDING GST 0% 10.50','CASH 20.00'
    ], [['Orange juice',2,800],['Garlic bread',1,250]],1050,[0],[],true],
    ['MY restaurant repeated tax analysis and unpaid modifiers', [
        'Chicken 1 RM18.00 S','Hot tea 1','Ice 1','SUB TOTAL RM18.00','GST 6% RM1.08',
        'TOTAL RM19.08','GST TAXABLE AMT 18.00','GST 6% 1.08','ZERO TAXABLE AMT 0.00'
    ], [['Chicken',1,1800]],1908,[60000],[]],
    ['MY tax after cash, subtotal is tax inclusive', [
        'Tea RM5.30 S','SUBTOTAL RM5.30','CASH RM10.00','YOUR CHANGE RM4.70','GST TAX AMT RM5.00','GST 6% RM0.30'
    ], [['Tea',1,530]],530,[60000],[],true],
    ['MY split price and unit price on the previous row', ['ITEM QTY PRICE AMOUNT','Orange @2.00','G5 2 2.12 4.24 SR',
        'NET AMT @ GST6% : 4.24','CASH PAID : 4.24'],[['Orange',2,424]],424,[60000],[],true],
    ['MY receipt and payment identifiers above items', [
        'NO 22','TAX INVOICE #A527001','PAYMENT TYPE: CASH','Toast 1 RM4.50 ST','Tea 1 RM3.00 ST',
        'GST 6% 0.45','GRAND TOTAL RM7.95','GST @6% INCLUDED IN TOTAL'
    ], [['Toast',1,450],['Tea',1,300]],795,[60000],[]],
    ['MY unit price repeated on a wrapped continuation', [
        'QTY DESCRIPTION AMOUNT','1 Curry 10.00 SR','Noodles @ 10.00','1 Lime 5.00SR','TOTAL 15.00'
    ], [['Curry Noodles',1,1000],['Lime',1,500]],1500,[],[]],
    ['MY item number and title below amount', [
        'QTY ITEM AMOUNT','1 *021 9.00 SR','Soup','2 601C 6.00 SR','Iced tea','3 SUB TOTAL 15.00',
        'SV CHARGE 10% 1.50','NET TOTAL 16.50'
    ], [['Soup',1,900],['Iced tea',2,600]],1650,[],[100000]],
    ['MY billed price with tax summary', [
        'QTY ITEM AMOUNT','1 Coffee 10.60 SR','TOTAL AMT INCL. @ GST 6% : 10.60','CASH 20.00',
        'GST SUMMARY AMOUNT TAX','SR 6% 10.00 0.60'
    ], [['Coffee',1,1060]],1060,[60000],[],true],
    ['MY unit price retained with integer currency', ['Rice RM20','Total RM20'],[['Rice',1,2000]],2000,[],[]],
    ['JP whole currency units', ['お茶 2杯 300 600円','合計 600円'],[['お茶',2,60000]],60000,[],[]],
    ['FR decimal comma, tax already included', ['2 Soupe 4,50 9,00 €','TVA 0,82 €','Total TTC 9,00 €'],
        [['Soupe',2,900]],900,[91111],[],true],
    ['MY dine-in tax included', [
        'Outlet 4823','GST REGN NO: AB-2222','QTY ITEM TOTAL','2 Ice tea 6.00','1 Sandwich 9.90',
        'EAT-IN TOTAL (INCL GST) 15.90','CASH TENDERED 20.00','CHANGE 4.10','TOTAL INCLUDES 6% GST 0.90'
    ], [['Ice tea',2,600],['Sandwich',1,990]],1590,[60000],[],true],
    ['MY quantity before title and trailing tax code', [
        'QTY DESCRIPTION PRICE AMOUNT','2 Teh tarik 2.50 5.00 S','1 Toast 4.50 4.50 SR',
        '2 SUB TOTAL RM9.50','SERVICE CHARGES 10% 0.95','6% SST 0.57','ROUND ADJ -0.02',
        'NETT TOTAL 11.00','PAID BY CASH 20.00','TOTAL QTY: 3','TAX SUMMARY','TOTAL: 9.50 0.57'
    ], [['Teh tarik',2,500],['Toast',1,450]],1100,[60000],[100000]],
    ['MY names above quantity, price and tax flags', [
        'DESCRIPTION QTY U.PRICE TOTAL TAX','Iced coffee','2 X 3.5000 7.00 SR','Kaya toast','1 X 3.00 3.00 ZRL',
        'TOTAL QTY: 3','TOTAL (EXCLUDING GST) 10.00','GST PAYABLE: 0.42','TOTAL (INCLUSIVE OF GST) 10.42',
        'ROUNDING ADJ: -0.02','TOTAL: 10.40','GST SUMMARY AMOUNT(RM) TAX(RM)','SR 6% 7.00 0.42','TOTAL 7.00 0.42'
    ], [['Iced coffee',2,700],['Kaya toast',1,300]],1040,[42000],[]],
    ['MY code, quantity, price, discount and extended amount', [
        'ITEM QTY U.PRICE DISC AMOUNT','201 Fried mee','2 8.00 1.00 15.00 S','319 Soup','1 6.00 0.00 6.00 S',
        'SUB TOTAL: 21.00','GST TAX AMT : RM 21.00','GST (6.0%) AMOUNT : RM 1.26','ROUND- 0.01-','TOTAL RM 22.25'
    ], [['Fried mee',2,1500],['Soup',1,600]],2225,[60000],[]],
    ['MY tax code before quantity, adjacent rows and amount-only service', [
        'ITEM QTY PRICE AMOUNT','Rice SR','2 1.50 RM 3.00','Noodles SR 1 7.00 RM 7.00','SUBTOTAL RM10.00',
        'SVC CHG RM1.00','TOTAL RM11.00','PAYMENT MODE AMOUNT','CARD RM11.00','TOTAL QTY 3'
    ], [['Rice',2,300],['Noodles',1,700]],1100,[],[100000]],
    ['MY food court unit quantity total on separate line', [
        'ITEM QTY TOTAL','SR I01234-Fish','RM5.30 2 RM10.60','TOTAL AMOUNT 10.60','GST @6%: 0.60',
        'NETT TOTAL: 10.60','CASH 20.00','GST SUMMARY AMOUNT TAX','TOTAL 10.00 0.60'
    ], [['Fish',2,1060]],1060,[60000],[],true],
    ['MY Malay columns, tax and service', [
        'Bil. Keterangan Harga Unit Jumlah CJP','1. Nasi ayam RM12.00 RM12.00','2. Air RM3.00 RM3.00',
        'Jumlah Kecil RM15.00','Caj Perkhidmatan 10% RM1.50','Cukai Perkhidmatan (6%) RM0.90',
        'Jumlah Keseluruhan RM17.40','Tunai RM20.00','Baki RM2.60'
    ], [['Nasi ayam',1,1200],['Air',1,300]],1740,[60000],[100000]],
    ['MY per-row discounts, summary and payment duplicates', [
        'Tea 2 RM5.50 ST','DISCOUNT RM-0.50','Rice 1 RM3.00 ST','DISCOUNT RM-0.30',
        'TOTAL (INCL GST) RM7.70','TOTAL PAID RM10.00','CHANGE RM2.30','DISCOUNT SUMMARY','DISCOUNT RM0.80'
    ], [['Tea',2,550],['Rice',1,300]],770,[],[]],
    ['MY tax included before rounding', [
        '2 x Coffee RM 10.02','STTL 10.02','GST @ 6% RM 0.57','TTL RM10.02','ROUNDING ADJ. 0.02-',
        '2 TOTAL RM10.00','GST SUMMARY','SR @ 6% 9.45 0.57'
    ], [['Coffee',2,1002]],1000,[60000],[],true],
    ['SG takeaway GST', ['QTY ITEM TOTAL','1 Ice cream 3.00','TAKEOUT TOTAL (incl GST) 3.00','TOTAL INCLUDES GST OF 0.25'],
        [['Ice cream',1,300]],300,[83333],[],true],
    ['ID grouped prices, local tax and cash', ['Rice 2 30.000','Tea 1 5.000','Sub Total Rp 35.000','Pajak (10%) 3.500',
        'Total Rp 38.500','Tunai 40.000','Kembali 1.500'], [['Rice',2,3000000],['Tea',1,500000]],3850000,[100000],[]],
    ['ID quantity between prices on next line', ['Bun','14,000 x2 28,000','SUBTTL 28,000','PB1 10% 2,800',
        'Dine In Total 30,800','Total Qty 2'], [['Bun',2,2800000]],3080000,[100000],[]],
    ['ID integer prices with no currency', ['1 Tea 5000','2 Rice 16000','TOTAL 21000','CASH 25000','CHANGE 4000'],
        [['Tea',1,500000],['Rice',2,1600000]],2100000,[],[]]
];
for (const [title,rows,items,total,tax,service,included=false] of layouts) {
    test(title,()=>{
        const r=parseReceipt(rows.join('\n'));
        assert.deepEqual(r.items.map(i=>[i.name,i.quantity,i.amount]),items);
        assert.equal(r.printed,total);
        assert.deepEqual(r.taxRates,tax);
        assert.deepEqual(r.serviceRates,service);
        assert.equal(r.included,included);
        assert.equal(split(r,r.items.map(i=>i.quantity)).total,total??items.reduce((sum,item)=>sum+item[2],0));
    });
}
test('a non-integral ratio is not a quantity, and two unrelated numbers stay separate',()=>{
    assert.equal(parseReceipt('DESCRIPTION QTY U.PRICE TOTAL\nRice 3.00 5.50\nTotal 5.50').items[0].quantity,1);
    assert.equal(parseReceipt('Soup\n2.00 6.00\nTotal 6.00').items.length,0);
});
test('quantity marks in a separate central column do not displace the dish names',()=>{
    const {receiptLines}=require('../SplitSnap/Receipt.js');
    const boxes=[['Kopi','2 X','SR','2.20','4.40'],['Tea','1 X','ZRL','1.00','1.00']].flatMap(
        (line,i)=>line.map((text,j)=>({text,x:j*100,y:30+i*24,h:15})));
    const r=parseReceipt(['Description Qty U.Price Total TAX',...receiptLines(boxes),'TOTAL 5.40'].join('\n'));
    assert.deepEqual(r.items.map(i=>[i.name,i.quantity,i.amount]),[['Kopi',2,440],['Tea',1,100]]);
});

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
