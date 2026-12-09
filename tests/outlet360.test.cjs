const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('static/outlet360.js','utf8');
function setup({stores=[{id:1,name:'Outlet A'}],fail=false,leadership=false}={}){
 const nodes=new Map(),calls=[],documentListeners={};
 const element=id=>{if(!nodes.has(id))nodes.set(id,{id,value:'',innerHTML:'',textContent:'',disabled:false,hidden:false,dataset:{},classList:{toggle(){}},replaceChildren(){this.innerHTML='';},append(){},setAttribute(){},addEventListener(){},querySelector(){return {disabled:false}},reset(){}});return nodes.get(id)};
 element('outlet').value=stores.length?'1':'';
 const response={attendance:{total:5,present:2,weekly_off:1,leave:1,not_checked_in:1},reports:[],complaints:[]};
 const context={document:{getElementById:element,querySelectorAll:()=>[],addEventListener(type,handler){documentListeners[type]=handler;},createElement:()=>({append(){}})},localStorage:{getItem:()=> 'session'},location:{replace(){}},appUrl:p=>p,Intl,Date,URL:{revokeObjectURL(){}},window:{addEventListener(){}},navigator:{},FormData:class{constructor(){this.values={kind:'Opening',event_time:'10:00',cleanliness:'Good',notes:'Daily check',led_working:true};}get(k){return this.values[k]??''}has(k){return !!this.values[k]}},fetch:async(path,options)=>{calls.push({path,options});if(fail)return {ok:false,json:async()=>({detail:'Access denied'})};return {ok:true,json:async()=>path.endsWith('/bootstrap')?{stores,can_manage:true,is_leadership:leadership,role:'HR',today:'2026-12-01'}:path.includes('/overview?')?{day:'2026-12-01',outlets:[{id:1,name:'Outlet A',managers:[{name:'Manager One',role:'Supervisor'}],...response}]}:path.endsWith('/reports')?{id:9,day:'2026-12-01'}:response}}};
 vm.runInNewContext(source,context);
 return {nodes,element,calls,context,documentListeners};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('loads scoped outlet dashboard and attendance totals with authentication',async()=>{const s=setup();await tick();assert.equal(s.calls.length,2);assert.equal(s.calls[0].options.headers.Authorization,'Bearer session');assert.match(s.calls[1].path,/store_id=1&day=2026-12-01/);assert.match(s.element('metrics').innerHTML,/On leave/);assert.equal(s.element('reportFields').disabled,false);});
test('unassigned account cannot submit outlet reports',async()=>{const s=setup({stores:[]});await tick();assert.equal(s.calls.length,1);assert.equal(s.element('reportFields').disabled,true);assert.equal(s.element('complaintFields').disabled,true);assert.match(s.element('message').textContent,/No active outlet/);});
test('failed loading leaves forms disabled and displays server error',async()=>{const s=setup({fail:true});await tick();assert.equal(s.element('reportFields').disabled,true);assert.match(s.element('message').textContent,/Access denied/);});
test('rejects report submission before a live photo is captured',async()=>{const s=setup();await tick();await s.element('reportForm').onsubmit({preventDefault(){},currentTarget:s.element('reportForm')});assert.match(s.element('message').textContent,/Capture at least one live photo/);assert.equal(s.calls.filter(c=>c.options.method==='POST').length,0);});
test('camera unavailable gives actionable error',async()=>{const s=setup();await tick();await s.element('startCamera').onclick();assert.match(s.element('message').textContent,/HTTPS or localhost/);});
test('historical dates disable daily submission',async()=>{const s=setup();await tick();s.element('day').value='2026-11-30';s.element('day').onchange();await tick();assert.equal(s.element('reportFields').disabled,true);assert.match(s.element('message').textContent,/Viewing history/);});
test('captured photo is posted with outlet and checks, then clears camera',async()=>{
 const s=setup();await tick();let stopped=false;
 s.context.navigator.mediaDevices={getUserMedia:async()=>({getTracks:()=>[{stop(){stopped=true}}]})};
 s.context.document.createElement=tag=>tag==='canvas'?{getContext:()=>({drawImage(){}}),toDataURL:()=> 'data:image/jpeg;base64,captured'}:{append(){}};
 s.element('camera').videoWidth=1280;s.element('camera').videoHeight=720;s.element('camera').play=async()=>{};
 await s.element('startCamera').onclick();s.element('takePhoto').onclick();
 await s.element('reportForm').onsubmit({preventDefault(){},currentTarget:s.element('reportForm')});
 const call=s.calls.find(c=>c.path.endsWith('/reports')&&c.options.method==='POST');
 assert.ok(call);const body=JSON.parse(call.options.body);assert.equal(body.store_id,1);assert.equal(body.kind,'Opening');assert.equal(body.led_working,true);assert.equal(body.floor_clean,false);assert.deepEqual(body.photos,['data:image/jpeg;base64,captured']);assert.equal(stopped,true);assert.equal(s.element('outlet').disabled,false);
});

test('leadership sees managers and pending checks across outlets',async()=>{const s=setup({leadership:true});await tick();assert.equal(s.element('leadership').hidden,false);assert.equal(s.element('dashboardTitle').textContent,'HR Dashboard');assert.match(s.element('outletCards').innerHTML,/Manager One/);assert.match(s.element('outletCards').innerHTML,/Opening: Pending/);assert.match(s.element('outletCards').innerHTML,/Review outlet/);assert.ok(s.calls.some(c=>c.path.includes('/overview?')));});

test('Display photo opens live camera directly',async()=>{
 const s=setup();await tick();let opened=false;
 const choices=['Opening','Closing','Display','Cleanliness'].map(value=>({value,disabled:false,checked:value==='Opening'}));
 s.context.document.querySelectorAll=selector=>selector.includes('input[name="kind"]')?choices:[];
 s.context.navigator.mediaDevices={getUserMedia:async()=>{opened=true;return {getTracks:()=>[{stop(){}}]};}};
 s.element('camera').play=async()=>{};
 await s.element('uploadDisplayPhoto').onclick();
 assert.equal(opened,true);
 assert.equal(s.element('cameraArea').hidden,false);
 assert.equal(s.element('dutySelect').value,'Display');
 assert.equal(choices.find(c=>c.value==='Display').checked,true);
});

test('manager sees scoped tools without leadership overview',async()=>{
 const s=setup();await tick();
 assert.equal(s.element('dashboardTitle').textContent,'Manager Dashboard');
 assert.equal(s.element('leadership').hidden,true);
 assert.equal(s.element('dashboardIntro').hidden,true);
 assert.equal(s.element('responsibilityPanel').hidden,false);
 assert.equal(s.element('responsibilityForm').hidden,false);
 for(const id of ['managerOpeningPhoto','managerClosingPhoto','uploadDisplayPhoto']){
  assert.equal(s.element(id).hidden,false);
  assert.equal(s.element(id).disabled,false);
 }
 assert.equal(s.calls.some(c=>c.path.includes('/overview?')),false);
});
test('manager dropdown closes empty messages and outside clicks while preserving employee selection',async()=>{
 const s=setup();await tick();
 let inside=true,empty=true,prevented=false;
 const dropdown={open:true,contains:()=>inside,querySelector:()=>empty?null:{}};
 s.context.document.querySelectorAll=()=>[dropdown];
 const click=()=>s.documentListeners.click({target:{},preventDefault(){prevented=true;}});
 click();assert.equal(dropdown.open,false);assert.equal(prevented,true);
 dropdown.open=true;empty=false;prevented=false;
 click();assert.equal(dropdown.open,true);assert.equal(prevented,false);
 inside=false;click();assert.equal(dropdown.open,false);
});

test('camera switches back and front, stopping the previous stream',async()=>{
 const s=setup();await tick();const requests=[];let stopped=0;
 s.context.navigator.mediaDevices={getUserMedia:async options=>{requests.push(options.video.facingMode);return {getTracks:()=>[{stop(){stopped++;}}]};}};
 s.element('camera').play=async()=>{};
 await s.element('startCamera').onclick();
 await s.element('switchCamera').onclick();
 await s.element('switchCamera').onclick();
 assert.equal(requests[0].ideal,'environment');
 assert.equal(requests[1].exact,'user');
 assert.equal(requests[2].exact,'environment');
 assert.equal(stopped,2);assert.equal(s.element('cameraArea').hidden,false);
 assert.equal(s.element('takePhoto').disabled,false);
});
test('unavailable front camera restores previous camera',async()=>{
 const s=setup();await tick();let requests=0;
 s.context.navigator.mediaDevices={getUserMedia:async options=>{requests++;if(options.video.facingMode.exact)throw new Error('Unavailable');return {getTracks:()=>[{stop(){}}]};}};
 s.element('camera').play=async()=>{};
 await s.element('startCamera').onclick();await s.element('switchCamera').onclick();
 assert.equal(requests,3);assert.equal(s.element('cameraArea').hidden,false);
 assert.match(s.element('cameraStatus').textContent,/Other camera unavailable/);
});
test('closing during camera switch stops the late stream',async()=>{
 const s=setup();await tick();let resolveSwitch,stopped=false;
 s.context.navigator.mediaDevices={getUserMedia:async()=>({getTracks:()=>[{stop(){}}]})};
 s.element('camera').play=async()=>{};await s.element('startCamera').onclick();
 s.context.navigator.mediaDevices.getUserMedia=()=>new Promise(resolve=>{resolveSwitch=resolve;});
 const switching=s.element('switchCamera').onclick();s.element('stopCamera').onclick();
 resolveSwitch({getTracks:()=>[{stop(){stopped=true;}}]});await switching;
 assert.equal(stopped,true);assert.equal(s.element('cameraArea').hidden,true);
});

test('camera overlay stays visible throughout delayed switch and fallback',async()=>{
 const s=setup();await tick();
 const mediaStream=()=>({getTracks:()=>[{stop(){}}]});
 s.context.navigator.mediaDevices={getUserMedia:async()=>mediaStream()};
 s.element('camera').play=async()=>{};await s.element('startCamera').onclick();
 let rejectSwitch,resolveFallback;
 s.context.navigator.mediaDevices.getUserMedia=options=>new Promise((resolve,reject)=>{
  assert.equal(s.element('cameraArea').hidden,false);
  if(options.video.facingMode.exact)rejectSwitch=reject;else resolveFallback=resolve;
 });
 const switching=s.element('switchCamera').onclick();
 assert.equal(s.element('cameraArea').hidden,false);
 assert.equal(s.element('takePhoto').disabled,true);
 rejectSwitch(new Error('Other camera unavailable'));await tick();
 assert.equal(s.element('cameraArea').hidden,false);
 resolveFallback(mediaStream());await switching;
 assert.equal(s.element('cameraArea').hidden,false);
 assert.equal(s.element('takePhoto').disabled,false);
});
