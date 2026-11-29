import assert from 'node:assert/strict';
import {associateTotals} from '../lib/associate-totals.ts';
const names=['Wael','Saad','Ayman'];
assert.deepEqual(associateTotals([],names),names.map(name=>({name,credit:0,debit:0,net:0})));
const entries=[{label:'Wael',direction:'credit',amount:1000},{label:'Wael',direction:'debit',amount:200},{label:'Saad',direction:'credit',amount:.1},{label:'Saad',direction:'credit',amount:.2},{label:'Ayman',direction:'debit',amount:50},{label:'Ancien apport',direction:'credit',amount:999},{label:'Wael',direction:null,amount:999}];
assert.deepEqual(associateTotals(entries,names),[{name:'Wael',credit:1000,debit:200,net:800},{name:'Saad',credit:.3,debit:0,net:.3},{name:'Ayman',credit:0,debit:50,net:-50}]);
entries[0].amount=1200;assert.equal(associateTotals(entries,names)[0].net,1000);
assert.equal(associateTotals(entries.slice(1),names)[0].net,-200);
console.log('PASS: apports par associé, crédits/débits, modifications, suppression, centimes et anciennes entrées.');
