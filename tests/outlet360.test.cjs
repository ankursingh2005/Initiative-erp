const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs'),vm=require('node:vm');
const source=fs.readFileSync('static/outlet360.js','utf8');
function setup({stores=[{id:1,name:'Outlet A'}],fail=false,leadership=false,role='HR',manage=true,duties=[],reports=[],dailyReports=[],responsibilities={Opening:[],Closing:[]}}={}){
 const nodes=new Map(),calls=[],documentListeners={};
 const element=id=>{if(!nodes.has(id))nodes.set(id,{id,value:'',innerHTML:'',textContent:'',disabled:false,hidden:false,dataset:{},classList:{toggle(){}},replaceChildren(){this.innerHTML='';},append(){},setAttribute(){},listeners:{},addEventListener(type,handler){this.listeners[type]=handler;},querySelector(){return {disabled:false}},reset(){}});return nodes.get(id)};
 element('outlet').value=stores.length?'1':'';
 const response={attendance:{total:5,present:2,weekly_off:1,leave:1,not_checked_in:1},reports:dailyReports,complaints:[],responsibilities,my_responsibilities:duties};
 const context={document:{body:{classList:{toggle(){}}},getElementById:element,querySelectorAll:()=>[],addEventListener(type,handler){documentListeners[type]=handler;},createElement:()=>({append(){}})},localStorage:{getItem:()=> 'session'},location:{replace(){}},appUrl:p=>p,Intl,Date,URL:{revokeObjectURL(){}},window:{addEventListener(){}},navigator:{},FormData:class{constructor(){this.values={kind:'Opening',event_time:'10:00',cleanliness:'Good',notes:'Daily check',led_working:true};}get(k){return this.values[k]??''}has(k){return !!this.values[k]}},fetch:async(path,options)=>{calls.push({path,options});if(fail)return {ok:false,json:async()=>({detail:'Access denied'})};return {ok:true,json:async()=>path.endsWith('/bootstrap')?{stores,can_manage:manage,is_leadership:leadership,role,today:'2026-12-01'}:path.includes('/overview?')?{day:'2026-12-01',outlets:[{id:1,name:'Outlet A',managers:[{name:'Manager One',role:'Supervisor'}],...response,reports}]}:path.endsWith('/reports')?{id:9,day:'2026-12-01'}:response}}};
 vm.runInNewContext(source,context);
 return {nodes,element,calls,context,documentListeners};
}
const dailyReport=(kind,id=1)=>({id,kind,submitted_by:'Manager',submitted_at:'2026-12-01T09:00:00',photos:[],details:{event_time:'09:00'}});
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
 assert.equal(s.element('cameraArea').hidden,true);assert.equal(stopped,true);assert.equal(s.element('camera').srcObject,null);
 await s.element('reportForm').onsubmit({preventDefault(){},currentTarget:s.element('reportForm')});
 const call=s.calls.find(c=>c.path.endsWith('/reports')&&c.options.method==='POST');
 assert.ok(call);const body=JSON.parse(call.options.body);assert.equal(body.store_id,1);assert.equal(body.kind,'Opening');assert.equal(body.led_working,true);assert.equal(body.floor_clean,false);assert.deepEqual(body.photos,['data:image/jpeg;base64,captured']);assert.ok(Number.isFinite(Date.parse(body.photo_captured_at)));assert.equal(stopped,true);assert.equal(s.element('outlet').disabled,false);
});

test('leadership sees managers and pending checks across outlets',async()=>{const s=setup({leadership:true});await tick();assert.equal(s.element('leadership').hidden,false);assert.equal(s.element('dashboardTitle').textContent,'HR Dashboard');assert.match(s.element('outletCards').innerHTML,/MANAGER ONE/);assert.match(s.element('outletCards').innerHTML,/Opening: <b class="check-time">Pending/);assert.match(s.element('outletCards').innerHTML,/Review outlet/);assert.ok(s.calls.some(c=>c.path.includes('/overview?')));});

test('Display photo opens live camera directly',async()=>{
 const s=setup({dailyReports:[dailyReport('Opening')]});await tick();let opened=false;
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
  assert.equal(s.element(id).disabled,id!=='managerOpeningPhoto');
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

test('Display closes after each capture and adds photos through the plus button',async()=>{
 const s=setup({dailyReports:[dailyReport('Opening')]});await tick();let stopped=0;
 s.element('dutySelect').value='Display';const BaseForm=s.context.FormData;s.context.FormData=class extends BaseForm{constructor(...args){super(...args);this.values.kind='Display';}};
 s.context.navigator.mediaDevices={getUserMedia:async()=>({getTracks:()=>[{stop(){stopped++;}}]})};
 s.context.document.createElement=tag=>tag==='canvas'?{getContext:()=>({drawImage(){}}),toDataURL:()=> 'data:image/jpeg;base64,captured'}:{append(){}};
 s.element('camera').videoWidth=1280;s.element('camera').videoHeight=720;s.element('camera').play=async()=>{};
 await s.element('startCamera').onclick();
 for(let i=1;i<=4;i++){
  s.element('takePhoto').onclick();
  assert.equal(s.element('cameraArea').hidden,true);assert.equal(stopped,i);
  assert.equal(s.element('addDisplayPhoto').hidden,i===4);
  if(i<4){await s.element('addDisplayPhoto').onclick();assert.equal(s.element('cameraArea').hidden,false);}
 }
 await s.element('reportForm').onsubmit({preventDefault(){},currentTarget:s.element('reportForm')});
 const call=s.calls.find(c=>c.path.endsWith('/reports')&&c.options.method==='POST');
 assert.equal(JSON.parse(call.options.body).photos.length,4);
 assert.equal(s.element('addDisplayPhoto').hidden,true);
});

 test('leadership cards show photo capture times in IST and leave missing checks pending',async()=>{
 const reports=[{kind:'Opening',details:{photo_captured_at:'2026-12-01T03:35:12Z',event_time:'08:00'}},{kind:'Closing',details:{photo_captured_at:'2026-12-01T16:15:30Z'}},{kind:'Display',details:{event_time:'12:40'}}];
 const s=setup({leadership:true,reports});await tick();const html=s.element('outletCards').innerHTML;
 assert.match(html,/Opening: <b class="check-time">09:05 am/);assert.match(html,/Closing: <b class="check-time">09:45 pm/);assert.match(html,/Display: <b class="check-time">12:40 pm/);assert.doesNotMatch(html,/Cleanliness: Pending/);assert.match(html,/3 \/ 3 complete/);assert.match(html,/progress max="3"/);
 });

test('Closing shows only closing checkboxes and restores general checks when switching back',async()=>{
 const s=setup({dailyReports:[dailyReport('Display')]});await tick();
 s.element('dutySelect').value='Closing';s.element('dutySelect').onchange();
 assert.equal(s.element('closingChecks').hidden,false);assert.equal(s.element('generalChecks').hidden,true);assert.equal(s.element('cleanlinessField').hidden,true);
 s.element('dutySelect').value='Opening';s.element('dutySelect').onchange();
 assert.equal(s.element('closingChecks').hidden,true);assert.equal(s.element('generalChecks').hidden,false);assert.equal(s.element('cleanlinessField').hidden,false);
});
test('Closing report history displays only power off and outlet locked results',async()=>{
 const s=setup();await tick();const fetch=s.context.fetch;
 s.context.fetch=async(path,options)=>path.includes('/dashboard?')?{ok:true,json:async()=>({attendance:{total:0,present:0,not_checked_in:0,weekly_off:0,leave:0},complaints:[],reports:[{id:1,kind:'Closing',submitted_by:'Manager',submitted_at:'2026-12-01T21:00:00',photos:[],details:{event_time:'21:00',cleanliness:'Good',power_off:true,locked:true}}]})}:fetch(path,options);
 s.element('refresh').onclick();await tick();const html=s.element('reports').innerHTML;
 assert.match(html,/Power off: OK/);assert.match(html,/Outlet locked: OK/);assert.doesNotMatch(html,/LEDs|Product arrangement|Price tags|Entrance|Counters|Floor|Cleanliness:/);
});

test('manager can open both photo checks with no team or with duties assigned to other employees',async()=>{
 for(const responsibilities of [{Opening:[],Closing:[]},{Opening:[2],Closing:[2]}]){
 const s=setup({responsibilities,dailyReports:[dailyReport('Display')]});await tick();
 const choices=['Opening','Closing','Display','Cleanliness'].map(value=>({value,disabled:false,checked:value==='Opening'}));
 s.context.document.querySelectorAll=selector=>selector.includes('input[name="kind"]')?choices:[];
 s.element('refresh').onclick();await tick();
 assert.equal(s.element('myResponsibilities').textContent,'');assert.equal(s.element('myResponsibilities').hidden,true);
 let opened=0;s.context.navigator.mediaDevices={getUserMedia:async()=>{opened++;return {getTracks:()=>[{stop(){}}]};}};s.element('camera').play=async()=>{};
 for(const kind of ['Opening','Closing']){
 assert.equal(choices.find(c=>c.value===kind).disabled,false);
 assert.equal(s.element('manager'+kind+'Photo').hidden,false);
 await s.element('manager'+kind+'Photo').onclick();assert.equal(s.element('dutySelect').value,kind);
 }
 assert.equal(opened,2);
 }
});

test('completed opening unlocks display and keeps closing locked until display submission',async()=>{
 const s=setup();await tick();const fetch=s.context.fetch;
 const choices=['Opening','Closing','Display','Cleanliness'].map(value=>({value,disabled:false,checked:value==='Opening'}));
 s.context.document.querySelectorAll=selector=>selector.includes('input[name="kind"]')?choices:[];
 s.context.fetch=async(path,options)=>path.includes('/dashboard?')?{ok:true,json:async()=>({attendance:{total:0,present:0,not_checked_in:0,weekly_off:0,leave:0},complaints:[],reports:[{id:1,kind:'Opening',submitted_by:'Manager',submitted_at:'2026-12-01T09:00:00',photos:[],details:{event_time:'09:00'}}]})}:fetch(path,options);
 s.element('refresh').onclick();await tick();
 assert.equal(s.element('managerOpeningPhoto').disabled,true);assert.equal(s.element('managerClosingPhoto').disabled,true);assert.equal(s.element('uploadDisplayPhoto').disabled,false);
 assert.equal(choices[0].disabled,true);assert.equal(choices[1].disabled,true);
 assert.equal(s.element('managerOpeningPhoto').textContent,'Opening: Completed');
 await s.element('managerOpeningPhoto').onclick();assert.equal(s.element('camera').srcObject,null);
 await s.element('reportForm').onsubmit({preventDefault(){},currentTarget:s.element('reportForm')});assert.match(s.element('message').textContent,/already been submitted/);
});

test('capture sequence locks display and closing before opening and locks all after closing',async()=>{
 const s=setup();await tick();assert.equal(s.element('uploadDisplayPhoto').disabled,true);assert.equal(s.element('managerClosingPhoto').disabled,true);
 s.element('dutySelect').value='Display';await s.element('startCamera').onclick();assert.match(s.element('message').textContent,/Submit Opening/);
 const done=setup({dailyReports:[dailyReport('Opening'),dailyReport('Display',2),dailyReport('Closing',3)]});await tick();
 for(const id of ['managerOpeningPhoto','uploadDisplayPhoto','managerClosingPhoto'])assert.equal(done.element(id).disabled,true);
 assert.match(done.element('reports').innerHTML,/history-meta/);
});

test('Opening and Closing allow one captured photo and block reopening camera for another',async()=>{
 for(const kind of ['Opening','Closing']){
 const s=setup({dailyReports:kind==='Closing'?[dailyReport('Opening'),dailyReport('Display',2)]:[]});await tick();s.element('dutySelect').value=kind;
 let opened=0;s.context.navigator.mediaDevices={getUserMedia:async()=>{opened++;return {getTracks:()=>[{stop(){}}]};}};
 s.context.document.createElement=tag=>tag==='canvas'?{getContext:()=>({drawImage(){}}),toDataURL:()=> 'data:image/jpeg;base64,captured'}:{append(){}};
 s.element('camera').videoWidth=1280;s.element('camera').videoHeight=720;s.element('camera').play=async()=>{};
 await s.element('startCamera').onclick();s.element('takePhoto').onclick();
 await s.element('startCamera').onclick();assert.equal(opened,1);assert.match(s.element('message').textContent,/Maximum 1 photo/);assert.equal(s.element('addDisplayPhoto').hidden,true);
 }
});

test('submitted details button opens report history for outlet users',async()=>{
 const s=setup({dailyReports:[dailyReport('Opening')]});await tick();let scrolled=false;
 s.element('reports').scrollIntoView=()=>{scrolled=true;};assert.equal(s.element('viewSubmittedReports').textContent,'Hide');s.element('viewSubmittedReports').onclick();assert.equal(s.element('history').hidden,true);assert.equal(s.element('viewSubmittedReports').textContent,'View');s.element('viewSubmittedReports').onclick();
 assert.equal(scrolled,true);assert.equal(s.element('viewSubmittedReports').textContent,'Hide');assert.match(s.element('reports').innerHTML,/MANAGER/);assert.match(s.element('reports').innerHTML,/Opening/);
});

test('editing saves details to existing report without posting new photos',async()=>{
 const report={...dailyReport('Opening'),can_edit:true};const s=setup({dailyReports:[report]});await tick();
 assert.match(s.element('reports').innerHTML,/data-edit-report="1"/);
 const form={matches:selector=>selector==='.report-edit-form',dataset:{reportId:'1'},querySelectorAll:()=>[]};
 await s.element('reports').listeners.submit({preventDefault(){},target:form});
 const call=s.calls.find(c=>c.options.method==='PATCH');assert.ok(call);assert.match(call.path,/reports\/1$/);
 const body=JSON.parse(call.options.body);assert.equal(body.kind,'Opening');assert.equal(body.event_time,'10:00');assert.equal(body.photos,undefined);assert.equal(body.photo_captured_at,undefined);
 assert.match(s.element('message').textContent,/updated successfully/);
});
test('reports without edit permission do not expose an edit button',async()=>{
 const s=setup({dailyReports:[dailyReport('Opening')]});await tick();assert.doesNotMatch(s.element('reports').innerHTML,/data-edit-report/);
});

test('heading time uses submission timestamp rather than the manually entered check time',async()=>{
 for(const submitted_at of ['2026-12-10T12:35:26','2026-12-10T07:05:26Z']){
 const report={...dailyReport('Opening'),submitted_at,details:{event_time:'12:33'}};
 const s=setup({dailyReports:[report]});await tick();const html=s.element('reports').innerHTML;
 assert.match(html,/Submitted 10\/12\/2026, 12:35 pm/);assert.equal((html.match(/12:35 pm/g)||[]).length,1);assert.doesNotMatch(html,/12:33/);
 }
});

test('Opening Google Review counts appear in history and save through edit',async()=>{
 const report={...dailyReport('Opening'),can_edit:true,details:{event_time:'09:00',successful_reviews:3,total_customer_visits:8}};
 const s=setup({dailyReports:[report]});await tick();assert.match(s.element('reports').innerHTML,/Successful reviews<\/span><b>3/);assert.match(s.element('reports').innerHTML,/Total customer visits<\/span><b>8/);
 const BaseForm=s.context.FormData;s.context.FormData=class extends BaseForm{constructor(...args){super(...args);this.values.successful_reviews='4';this.values.total_customer_visits='10';}};
 const form={matches:()=>true,dataset:{reportId:'1'},querySelectorAll:()=>[]};await s.element('reports').listeners.submit({preventDefault(){},target:form});
 const body=JSON.parse(s.calls.find(c=>c.options.method==='PATCH').options.body);assert.equal(body.successful_reviews,4);assert.equal(body.total_customer_visits,10);
});
test('Google Review rejects more successful reviews than customer visits',async()=>{
 const s=setup({dailyReports:[{...dailyReport('Opening'),can_edit:true}]});await tick();
 const BaseForm=s.context.FormData;s.context.FormData=class extends BaseForm{constructor(...args){super(...args);this.values.successful_reviews='5';this.values.total_customer_visits='2';}};
 await s.element('reports').listeners.submit({preventDefault(){},target:{matches:()=>true,dataset:{reportId:'1'}}});
 assert.match(s.element('message').textContent,/cannot exceed/);assert.equal(s.calls.some(c=>c.options.method==='PATCH'),false);
});

test('overview metric buttons filter outlets and expose unresolved complaint details',async()=>{
 const s=setup({leadership:true});await tick();const fetch=s.context.fetch;
 const base={managers:[],attendance:{total:0,present:0,not_checked_in:0,weekly_off:0,leave:0}};
 const outlets=[{...base,id:1,name:'Reporting Store',reports:[dailyReport('Opening')],complaints:[{title:'Broken light',priority:'High',status:'Open'}]},{...base,id:2,name:'Waiting Store',reports:[],complaints:[]}];
 s.context.fetch=async(path,options)=>path.includes('/overview?')?{ok:true,json:async()=>({day:'2026-12-01',outlets})}:fetch(path,options);
 const click=async index=>{s.element('overviewMetrics').listeners.click({target:{closest:()=>({dataset:{overviewFilter:String(index)}})}});await tick();};
 await click(1);assert.match(s.element('outletCards').innerHTML,/Reporting Store/);assert.doesNotMatch(s.element('outletCards').innerHTML,/Waiting Store/);
 await click(2);assert.match(s.element('outletCards').innerHTML,/Waiting Store/);assert.doesNotMatch(s.element('outletCards').innerHTML,/Reporting Store/);
 await click(3);assert.match(s.element('outletCards').innerHTML,/Broken light/);assert.doesNotMatch(s.element('outletCards').innerHTML,/Waiting Store/);
 await click(0);assert.match(s.element('outletCards').innerHTML,/Reporting Store/);assert.match(s.element('outletCards').innerHTML,/Waiting Store/);
});

test('Accounts Manager has only Opening cleanliness and Closing with no Display prerequisite',async()=>{
 const s=setup({role:'AccountsManager',dailyReports:[dailyReport('Opening')]});await tick();
 assert.equal(s.element('uploadDisplayPhoto').hidden,true);assert.equal(s.element('managerClosingPhoto').disabled,false);
 assert.doesNotMatch(s.element('reports').innerHTML,/history-display/);assert.match(s.element('reports').innerHTML,/Cleanliness/);assert.doesNotMatch(s.element('reports').innerHTML,/Product arrangement|Price tags|Google Review/);
 s.element('dutySelect').value='Opening';s.element('dutySelect').onchange();assert.equal(s.element('accountOpeningChecks').hidden,false);assert.equal(s.element('generalChecks').hidden,true);assert.equal(s.element('cleanlinessField').hidden,true);
 s.element('dutySelect').value='Closing';s.element('dutySelect').onchange();assert.equal(s.element('closingChecks').hidden,false);assert.equal(s.element('accountOpeningChecks').hidden,true);
});

test('report photos open in a dialog and close using cross or Escape',async()=>{
 const s=setup();await tick();const fetch=s.context.fetch;let thumbnail;
 s.context.URL.createObjectURL=()=> 'blob:test-photo';
 s.context.document.createElement=()=>({setAttribute(){},append(){}});
 s.context.document.querySelector=selector=>selector.startsWith('[data-photos=')?{append(link){thumbnail=link;}}:null;
 const report={...dailyReport('Opening'),photos:[9]};
 s.context.fetch=async(path,options)=>path.includes('/dashboard?')?{ok:true,json:async()=>({attendance:{total:0,present:0,not_checked_in:0,weekly_off:0,leave:0},reports:[report],complaints:[]})}:path.includes('/photos/')?{ok:true,blob:async()=>({})}:fetch(path,options);
 const viewer=s.element('photoViewer');viewer.showModal=()=>{viewer.open=true;};viewer.close=()=>{viewer.open=false;};s.element('closePhotoViewer').focus=()=>{};
 s.element('refresh').onclick();await tick();assert.ok(thumbnail);let prevented=false;thumbnail.onclick({preventDefault(){prevented=true;}});
 assert.equal(prevented,true);assert.equal(viewer.open,true);assert.equal(s.element('photoViewerImage').src,'blob:test-photo');assert.equal(s.element('photoViewerTitle').textContent,'Opening photo');
 s.element('closePhotoViewer').onclick();assert.equal(viewer.open,false);
 thumbnail.onclick({preventDefault(){}});viewer.listeners.cancel({preventDefault(){}});assert.equal(viewer.open,false);
});

test('all outlets calendar syncs report date and reloads overview for the chosen date',async()=>{
 const s=setup({leadership:true});await tick();assert.equal(s.element('overviewDay').value,'2026-12-01');
 s.element('overviewDay').value='2026-11-20';s.element('overviewDay').onchange();await tick();
 assert.equal(s.element('day').value,'2026-11-20');assert.equal(s.element('reportFields').disabled,true);
 assert.ok(s.calls.some(c=>c.path==='/api/outlet360/overview?day=2026-11-20'));
 assert.ok(s.calls.some(c=>c.path.includes('/dashboard?store_id=1&day=2026-11-20')));
 s.element('day').value='2026-11-21';s.element('day').onchange();await tick();assert.equal(s.element('overviewDay').value,'2026-11-21');
});

test('assigned team can access their photo action and history without manager role',async()=>{
 for(const kind of ['Opening','Closing']){
 const s=setup({manage:false,role:'SalesExecutive',duties:[kind],responsibilities:{Opening:[7],Closing:[7]},dailyReports:kind==='Closing'?[dailyReport('Opening'),dailyReport('Display',2)]:[]});await tick();
 const choices=['Opening','Closing','Display','Cleanliness'].map(value=>({value,checked:value==='Opening',disabled:false}));
 s.context.document.querySelectorAll=selector=>selector.includes('input[name="kind"]')?choices:[];s.element('refresh').onclick();await tick();
 assert.equal(s.element('managerPhotoActions').hidden,false);assert.equal(s.element('manager'+kind+'Photo').hidden,false);assert.equal(s.element('manager'+kind+'Photo').disabled,false);assert.equal(s.element('responsibilityForm').hidden,true);
 let opened=false;s.context.navigator.mediaDevices={getUserMedia:async()=>{opened=true;return {getTracks:()=>[{stop(){}}]};}};s.element('camera').play=async()=>{};
 await s.element('manager'+kind+'Photo').onclick();assert.equal(opened,true);assert.equal(s.element('dutySelect').value,kind);
 }
});
test('team assigned both duties advances to Closing when earlier checks are complete',async()=>{
 const s=setup({manage:false,duties:['Opening','Closing'],responsibilities:{Opening:[7],Closing:[7]},dailyReports:[dailyReport('Opening'),dailyReport('Display',2)]});await tick();
 const choices=['Opening','Closing','Display','Cleanliness'].map(value=>({value,checked:value==='Opening',disabled:false}));
 s.context.document.querySelectorAll=selector=>selector.includes('input[name="kind"]')?choices:[];s.element('refresh').onclick();await tick();
 assert.equal(choices.find(c=>c.value==='Closing').checked,true);assert.equal(choices.find(c=>c.value==='Closing').disabled,false);
});

test('Review outlet opens details in place with no scroll and returns them on close',async()=>{
 const s=setup({leadership:true});await tick();let scrolled=false,moved=false,restored=false;
 s.element('history').hidden=true;s.element('reports').scrollIntoView=()=>{scrolled=true;};
 s.element('outletReviewBody').append=node=>{moved=node===s.element('history');};s.element('historyHome').append=node=>{restored=node===s.element('history');};
 const dialog=s.element('outletReview');dialog.showModal=()=>{dialog.open=true;};dialog.close=()=>{dialog.open=false;dialog.listeners.close();};s.element('closeOutletReview').focus=()=>{};
 const button={dataset:{reviewOutlet:'1'},closest:()=>({querySelector:()=>({textContent:'Outlet A'})})};
 s.element('outletCards').listeners.click({target:{closest:()=>button}});await tick();
 assert.equal(dialog.open,true);assert.equal(moved,true);assert.equal(scrolled,false);assert.equal(s.element('history').hidden,false);assert.match(s.element('outletReviewTitle').textContent,/Outlet A/);
 s.element('closeOutletReview').onclick();assert.equal(dialog.open,false);assert.equal(restored,true);assert.equal(s.element('history').hidden,true);
});

test('outlet review calendar reloads selected outlet history and rejects future or empty dates',async()=>{
 const s=setup({leadership:true});await tick();
 s.element('outletReview').showModal=()=>{s.element('outletReview').open=true;};s.element('closeOutletReview').focus=()=>{};
 const button={dataset:{reviewOutlet:'1'},closest:()=>({querySelector:()=>({textContent:'Outlet A'})})};
 s.element('outletCards').listeners.click({target:{closest:()=>button}});await tick();
 assert.equal(s.element('outletReviewDay').value,'2026-12-01');assert.equal(s.element('outletReviewDay').max,'2026-12-01');
 s.element('outletReviewDay').value='2026-11-20';s.element('outletReviewDay').onchange();await tick();
 assert.equal(s.element('day').value,'2026-11-20');assert.equal(s.element('overviewDay').value,'2026-11-20');
 assert.ok(s.calls.some(c=>c.path.includes('/dashboard?store_id=1&day=2026-11-20')));assert.equal(s.element('outletReview').open,true);
 const count=s.calls.length;
 for(const value of ['', '2026-12-02']){s.element('outletReviewDay').value=value;s.element('outletReviewDay').onchange();assert.equal(s.element('outletReviewDay').value,'2026-11-20');}
 assert.equal(s.calls.length,count);
});

test('calendar input immediately replaces reports with the chosen days response and ignores older requests',async()=>{
 const s=setup({dailyReports:[dailyReport('Opening')]});await tick();
 const pending=[];
 s.context.fetch=(path,options)=>new Promise(resolve=>pending.push({path,options,resolve}));
 const choose=day=>{s.element('outletReviewDay').value=day;s.element('outletReviewDay').oninput();};
 const response=name=>({ok:true,json:async()=>({attendance:{total:0,present:0,weekly_off:0,leave:0,not_checked_in:0},reports:[{...dailyReport('Opening'),submitted_by:name}],complaints:[],responsibilities:{Opening:[],Closing:[]},my_responsibilities:[]})});
 choose('2026-11-20');assert.match(s.element('reports').innerHTML,/Loading/);
 assert.match(pending[0].path,/store_id=1&day=2026-11-20/);assert.equal(pending[0].options.cache,'no-store');
 choose('2026-11-21');assert.match(pending[1].path,/day=2026-11-21/);
 pending[1].resolve(response('Selected day manager'));await tick();
 assert.match(s.element('reports').innerHTML,/SELECTED DAY MANAGER/);
 pending[0].resolve(response('Older day manager'));await tick();
 assert.match(s.element('reports').innerHTML,/SELECTED DAY MANAGER/);assert.doesNotMatch(s.element('reports').innerHTML,/OLDER DAY MANAGER/);
 const count=pending.length;s.element('outletReviewDay').onchange();assert.equal(pending.length,count);
});
