const {test}=require('node:test');
const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('static/incentive-forms.js','utf8');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function setup({manage=false,review=false,plans=[{id:1,name:'Plan One',description:'One offer',active:true}],requested=1,failSubmit=false,entries=[],view=(manage||review?'manage':'fill')}={}){
 const nodes=new Map(),calls=[];let serial=0;
 const element=id=>{if(!nodes.has(id))nodes.set(id,{value:'',textContent:'',innerHTML:'',hidden:false,disabled:false,classList:{toggle(){}},focus(){},reset(){},replaceChildren(){this.innerHTML='';},elements:new Proxy({},{get:(target,key)=>target[key]??={value:'',checked:false,focus(){}}})});return nodes.get(id);};
 const location={pathname:'/erp/incentive-forms',href:'https://erp.test/erp/incentive-forms?plan='+requested+'&view='+view,replace(){}};
 const context={document:{body:{classList:{toggle(){}}},getElementById:element},localStorage:{getItem:()=> 'token'},location,history:{replaceState(_a,_b,url){location.href='https://erp.test'+url;}},URL,Intl,Date,crypto:{randomUUID:()=> 'request-'+(++serial)},FormData:class{constructor(form){this.values=form.values||{};}get(key){return this.values[key]??'';}has(key){return !!this.values[key];}},fetch:async(path,options={})=>{calls.push({path,options});if(options.method==='POST'&&path.endsWith('/entries'))return failSubmit?{ok:false,json:async()=>({detail:'Try again'})}:{ok:true,json:async()=>({id:42})};return {ok:true,json:async()=>path.endsWith('/plans')?{plans,can_manage:manage,can_review:review,name:'EMPLOYEE',today:'2026-12-10'}:options.method==='POST'||options.method==='PUT'?{id:2}:{entries}};}};
 vm.runInNewContext(source,context);return {element,calls,context};
}
test('plan-specific deep link opens the correct internal form with all six fields',async()=>{
 const s=setup({plans:[{id:1,name:'Plan One',active:true},{id:2,name:'Plan Two',active:true}],requested:2});await tick();
 assert.equal(s.element('planTitle').textContent,'Plan Two');assert.equal(s.element('entryFields').disabled,false);assert.equal(s.element('newPlan').hidden,true);
 assert.equal(s.calls.some(c=>c.path==='/erp/api/incentive-forms/plans/2/entries'),false);assert.equal(s.element('entriesPanel').hidden,false);assert.ok(s.calls.some(c=>c.path.endsWith('/my-entries')));
 const html=fs.readFileSync('static/incentive-forms.html','utf8');for(const field of ['invoice_no','invoice_date','item_name','amount','sales_person_name','upi_mobile'])assert.ok(html.includes('name="'+field+'"'));
});
test('submissions target only the selected plan and retain entered decimal amounts',async()=>{
 const s=setup();await tick();const form=s.element('entryForm');form.values={invoice_no:'INV-9',invoice_date:'2026-12-10',item_name:'Heater',amount:'1999.50',sales_person_name:'Person',upi_mobile:'9876543210'};
 await form.onsubmit({preventDefault(){},currentTarget:form});const call=s.calls.find(c=>c.options.method==='POST');assert.match(call.path,/plans\/1\/entries$/);
 const body=JSON.parse(call.options.body);assert.equal(body.amount,'1999.50');assert.equal(body.upi_mobile,'9876543210');assert.equal(body.request_id,'request-1');assert.match(s.element('message').textContent,/#42/);
});
test('failed submission keeps the retry key and rejects invalid phone numbers',async()=>{
 const s=setup({failSubmit:true});await tick();const form=s.element('entryForm');form.values={invoice_no:'I',invoice_date:'2026-12-10',item_name:'Item',amount:'10',sales_person_name:'Person',upi_mobile:'9876543210'};
 for(let i=0;i<2;i++)await form.onsubmit({preventDefault(){},currentTarget:form});const writes=s.calls.filter(c=>c.options.method==='POST');assert.equal(writes.length,2);assert.equal(JSON.parse(writes[0].options.body).request_id,JSON.parse(writes[1].options.body).request_id);
 form.values.upi_mobile='123';await form.onsubmit({preventDefault(){},currentTarget:form});assert.equal(s.calls.filter(c=>c.options.method==='POST').length,2);
});
test('closed plans remain viewable but cannot receive submissions',async()=>{
 const s=setup({plans:[{id:1,name:'Closed plan',active:false}]});await tick();assert.equal(s.element('entryFields').disabled,true);assert.equal(s.element('planBadge').textContent,'Form closed');
 await s.element('entryForm').onsubmit({preventDefault(){}});assert.match(s.element('message').textContent,/closed/);assert.equal(s.calls.some(c=>c.options.method==='POST'),false);
});
test('Admin can create independent incentive plans; reviewers can export',async()=>{
 const s=setup({manage:true,review:true});await tick();assert.equal(s.element('newPlan').hidden,false);assert.equal(s.element('exportEntries').hidden,false);
 s.element('newPlan').onclick();assert.equal(s.element('planEditor').hidden,false);const form=s.element('planForm');form.values={name:'Another plan',description:'Different offer',active:true};await form.onsubmit({preventDefault(){},currentTarget:form});
 const write=s.calls.find(c=>c.options.method==='POST');assert.equal(write.path,'/erp/api/incentive-forms/plans');assert.equal(JSON.parse(write.options.body).name,'Another plan');
});

const savedEntry={id:7,invoice_no:'INV-7',invoice_date:'2026-12-10',item_name:'Heater',amount:'500',sales_person_name:'Person',upi_mobile:'9876543210',submitted_at:'2026-12-10T10:00:00+05:30'};
test('ordinary employees see their own history without editing controls',async()=>{
 const s=setup({entries:[savedEntry]});await tick();assert.equal(s.element('entriesPanel').hidden,false);assert.equal(s.element('editPlan').hidden,true);assert.equal(s.element('newPlan').hidden,true);assert.match(s.element('entryRows').innerHTML,/INV-7/);assert.doesNotMatch(s.element('entryRows').innerHTML,/data-edit-entry/);
 s.element('newPlan').onclick();assert.equal(s.element('planEditor').hidden,true);
 s.element('entryRows').onclick({target:{closest:()=>({dataset:{editEntry:'7'}})}});assert.equal(s.element('submitEntry').textContent,'Submit incentive form');
});
test('read-only reviewers see entries with no editing controls',async()=>{
 const s=setup({review:true,entries:[savedEntry]});await tick();assert.equal(s.element('entriesPanel').hidden,false);assert.match(s.element('entryRows').innerHTML,/INV-7/);assert.doesNotMatch(s.element('entryRows').innerHTML,/data-edit-entry/);assert.equal(s.element('editPlan').hidden,true);
});
test('Admin and HR can edit a filled entry without creating a new submission',async()=>{
 const s=setup({manage:true,review:true,entries:[savedEntry]});await tick();assert.match(s.element('entryRows').innerHTML,/data-edit-entry="7"/);
 s.element('entryRows').onclick({target:{closest:()=>({dataset:{editEntry:'7'}})}});assert.equal(s.element('entryForm').elements.invoice_no.value,'INV-7');assert.equal(s.element('submitEntry').textContent,'Save changes');
 const form=s.element('entryForm');form.values={invoice_no:'INV-7',invoice_date:'2026-12-10',item_name:'Corrected heater',amount:'600',sales_person_name:'Person',upi_mobile:'9876543210'};
 await form.onsubmit({preventDefault(){},currentTarget:form});const patch=s.calls.find(c=>c.options.method==='PATCH');assert.equal(patch.path,'/erp/api/incentive-forms/plans/1/entries/7');assert.equal(JSON.parse(patch.options.body).request_id,undefined);assert.equal(s.calls.some(c=>c.options.method==='POST'),false);
});

test('fill link shows the form and own history with no management controls',async()=>{
 const s=setup({manage:true,review:true,view:'fill',entries:[savedEntry]});await tick();
 assert.equal(s.element('entryPanel').hidden,false);assert.equal(s.element('entriesPanel').hidden,false);assert.equal(s.element('pageHeader').hidden,true);assert.equal(s.element('planSelector').hidden,true);assert.equal(s.element('newPlan').hidden,true);assert.equal(s.element('editPlan').hidden,true);
 assert.equal(s.calls.some(c=>c.path.endsWith('/entries')),false);
});
test('ADS management view shows plan submissions without the fill form',async()=>{
 const s=setup({manage:true,review:true,view:'manage',entries:[savedEntry]});await tick();assert.equal(s.element('entryPanel').hidden,true);assert.equal(s.element('entriesPanel').hidden,false);assert.equal(s.element('pageHeader').hidden,false);assert.equal(s.element('planSelector').hidden,false);
});

test('users can submit multiple entries with a new request key after each success',async()=>{
 const s=setup();await tick();const form=s.element('entryForm');const values={invoice_no:'INV-MULTI',invoice_date:'2026-12-10',item_name:'Item',amount:'100',sales_person_name:'Person',upi_mobile:'9876543210'};
 for(let i=0;i<2;i++){form.values={...values};await form.onsubmit({preventDefault(){},currentTarget:form});}
 const writes=s.calls.filter(c=>c.options.method==='POST');assert.equal(writes.length,2);assert.notEqual(JSON.parse(writes[0].options.body).request_id,JSON.parse(writes[1].options.body).request_id);
 assert.equal(s.element('entriesTitle').textContent,'My submission history');assert.equal(s.element('entriesPanel').hidden,false);assert.ok(s.calls.filter(c=>c.path.endsWith('/my-entries')).length>=3);
});

test('previous and new offers stay selectable with separate preview and history',async()=>{
 const plans=[{id:1,name:'DEC OFFERS',description:'Previous offer terms',active:true,created_at:'2026-12-01T10:00:00'},{id:2,name:'DEC OFFERS',description:'New offer terms',active:true,created_at:'2026-12-10T11:00:00'}];
 const s=setup({manage:true,review:true,plans,requested:1});await tick();assert.match(s.element('planSelect').innerHTML,/#1/);assert.match(s.element('planSelect').innerHTML,/#2/);assert.equal(s.element('offerDescription').textContent,'Previous offer terms');assert.match(s.element('entriesTitle').textContent,/#1/);
 s.element('planSelect').value='2';s.element('planSelect').onchange();await tick();assert.equal(s.element('offerDescription').textContent,'New offer terms');assert.match(s.element('entriesTitle').textContent,/#2/);assert.ok(s.calls.some(c=>c.path.endsWith('/plans/2/entries')));
 s.element('planSelect').value='1';s.element('planSelect').onchange();await tick();assert.equal(s.element('offerDescription').textContent,'Previous offer terms');assert.ok(s.calls.filter(c=>c.path.endsWith('/plans/1/entries')).length>=2);
});
