const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict');
const nodes=new Map();
function element(){return {value:'',textContent:'',hidden:false,style:{},dataset:{},addEventListener(type,fn){this[type]=fn;},focus(){},setAttribute(){},setCustomValidity(){},querySelector(){return element();},querySelectorAll(){return [];},checkValidity(){return true;},elements:new Proxy({},{get:(t,k)=>t[k]??=(element())})};}
const context={setInterval(){},console,Intl,Date,Number,String,Math,Set,JSON,URL,setTimeout,Blob,
 location:{pathname:'/ems'},localStorage:{getItem(){return null;}},
 document:{getElementById:id=>{if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);},querySelectorAll(){return [];},addEventListener(){}},
 window:{addEventListener(){},matchMedia(){return {matches:false};}}};
vm.createContext(context);vm.runInContext(fs.readFileSync('static/salary-distribution-math.js','utf8'),context);vm.runInContext(fs.readFileSync('static/ems.js','utf8'),context);



vm.runInContext(`state.month='2026-11';state.weekoffIncentives=[{user_id:1,incentive:10000,deduction:5000}];
currentDistributionRows=()=>[{user_id:1,profile_id:1,total_earning:2400000,actual_gross_earning:2400000,weekoff_availed:3,net_amount:2000000}];
filtered=()=>[{user_id:1,name:'Test',employee_id:'001',profile_id:1}];renderWeekoffTable();`,context);
assert.equal(vm.runInContext('currentWeekoffRows()[0].payable',context),85000);
assert.equal(vm.runInContext('currentTotalSalaryRows()[0].total_salary',context),2085000);
assert.match(nodes.get('weekoffRows').innerHTML,/data-weekoff-deduction="1" value="50.00"/);
assert.equal(vm.runInContext('salaryWorkbookPayload().weekoff_rows[0][10]',context),850);
vm.runInContext("deductionDrafts.set('2026-11:1',20000);renderWeekoffTotals();",context);
assert.equal(vm.runInContext('currentTotalSalaryRows()[0].total_salary',context),2070000);
vm.runInContext("state.month='2026-12';state.weekoffIncentives=[];",context);
assert.equal(vm.runInContext('currentWeekoffRows()[0].deduction',context),0);
console.log('Deduction salary calculations and export checks passed');

(async()=>{
 context.document.querySelector=()=>null;
 vm.runInContext("state.month='2026-11';state.weekoffIncentives=[];deductionDrafts.set('2026-11:1',12345);globalThis.requests=[];api=async(url,options)=>{requests.push({url,body:JSON.parse(options.body)});};",context);
 await vm.runInContext("saveDeduction(1,'2026-11')",context);
 assert.equal(vm.runInContext('requests[0].body.deduction',context),'123.45');
 assert.equal(vm.runInContext('deductionDrafts.size',context),0);
 assert.equal(vm.runInContext('state.weekoffIncentives[0].deduction',context),12345);
 console.log('Deduction autosave check passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
