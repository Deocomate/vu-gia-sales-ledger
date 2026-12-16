// Đổi cả bộ ban thờ sang dòng men khác: ghép đúng mã, đổi qua rồi đổi lại ra bộ cũ.
import assert from 'node:assert/strict';
import { switchGlaze } from '../../web/src/altar/glaze.js';

const p = (code, name, size, glaze, price) => ({ code, name, size, glaze, unit: 'Cái', price });
const products = [
  p('L1', 'Bát hương rồng kĩ', 'Ø22', 'Men lam', 100), p('LV1', 'Bát hương rồng kĩ', 'Ø22', 'Lam vàng kim', 200),
  p('R1', 'Bát hương', 'Ø22', 'Men rạn', 300), p('R2', 'Bát hương', 'Ø20', 'Men rạn', 250),
  p('L2', 'Lọ lượn sen', 'S1 (H35)', 'Men lam', 500), p('R3', 'Lọ lượn sen', 'H35', 'Men rạn', 600),
  p('L3', 'Đỉnh rồng', '', 'Men lam', 900),
];
const line = (code, qty, extra) => { const x = products.find((v) => v.code === code); return { lid: code, code, name: x.name, size: x.size, pattern: '', glaze: x.glaze, unit: x.unit, price: x.price, qty, ...extra }; };
const set = [line('L1', 1, { price: 90, manual: true }), line('L2', 2), line('L3', 1)];

const gold = switchGlaze(set, 'Lam vàng kim', products);
assert.deepEqual(gold.items.map((l) => [l.code, l.price]), [['LV1', 200], ['L2', 500], ['L3', 900]]);
assert.equal(gold.none, 2);

const ran = switchGlaze(set, 'Men rạn', products);
assert.deepEqual(ran.items.map((l) => [l.code, l.qty]), [['R1', 1], ['R3', 2], ['L3', 1]]);
assert.equal(ran.near, 1);
assert.equal(ran.none, 1);
assert.equal(set[0].code, 'L1', 'không sửa danh sách cũ');

const back = switchGlaze(ran.items, 'Men lam', products);
assert.deepEqual(back.items.map((l) => [l.code, l.price, !!l.manual, l.swapNote]), [['L1', 90, true, undefined], ['L2', 500, false, undefined], ['L3', 900, false, undefined]]);
const swapped = [{ ...ran.items[0], code: 'R3', name: 'Lọ lượn sen', size: 'H35' }];
assert.equal(switchGlaze(swapped, 'Men lam', products).items[0].code, 'L2');
console.log('altar-glaze: đạt');
