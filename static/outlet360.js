(() => {
'use strict';
const $ = id => document.getElementById(id);
const token = localStorage.getItem('token');
if (!token) { location.replace(appUrl('/login')); return; }
$('homeLink').href = appUrl('/home');
let isLeadership=false, overviewVersion=0;
let photoCapturedAt=0, cameraFacing='environment', cameraVersion=0, cameraBusy=false;
let today='', canManage=false, stream=null, photos=[], photoUrls=[], loadVersion=0, loading=true, saving=false;
const checkLabels={led_working:'LEDs / demos',products_arranged:'Product arrangement',price_tags:'Price tags',entrance_clean:'Entrance',counters_clean:'Counters',floor_clean:'Floor',power_off:'Power off',locked:'Outlet locked'};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function message(text,error=false){$('message').textContent=text;$('message').classList.toggle('error',error);}
async function api(path,options={}) {
 const response=await fetch('/api/outlet360'+path,{...options,headers:{Authorization:'Bearer '+token,...(options.body?{'Content-Type':'application/json'}:{}),...options.headers}});
 if(!response.ok){let data={};try{data=await response.json();}catch{}throw new Error(typeof data.detail==='string'?data.detail:'Unable to save or load. Check the fields and try again.');}
 return response.json();
}
function setFormState(){const unavailable=loading||saving||!$('outlet').value;$('reportFields').disabled=unavailable||$('day').value!==today;$('complaintFields').disabled=unavailable;$('outlet').disabled=saving;$('day').disabled=saving;$('refresh').disabled=saving;$('responsibilityFields').disabled=unavailable;$('uploadDisplayPhoto').disabled=unavailable||$('day').value!==today;$('managerOpeningPhoto').disabled=unavailable||$('day').value!==today;$('managerClosingPhoto').disabled=unavailable||$('day').value!==today;}
function releaseCameraStream(){if(stream)stream.getTracks().forEach(track=>track.stop());stream=null;$('camera').srcObject=null;}
function stopCamera(){cameraVersion++;releaseCameraStream();$('cameraArea').hidden=true;}
function showTab(name){document.querySelectorAll('.tab-panel').forEach(p=>p.hidden=p.id!==name);document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===name)));if(name!=='daily')stopCamera();}
function renderPreviews(){const container=$('previews');container.replaceChildren();photos.forEach((src,index)=>{const wrapper=document.createElement('div');wrapper.className='photo';const img=document.createElement('img');img.src=src;img.alt='Captured outlet photo '+(index+1);const remove=document.createElement('button');remove.type='button';remove.textContent='Remove photo';remove.onclick=()=>{photos.splice(index,1);renderPreviews();};wrapper.append(img,remove);container.append(wrapper);});}
function releasePhotos(){photoUrls.forEach(URL.revokeObjectURL);photoUrls=[];}
async function renderPhotos(reports,version){for(const report of reports){for(const id of report.photos){try{const response=await fetch('/api/outlet360/photos/'+id,{headers:{Authorization:'Bearer '+token}});if(!response.ok)throw new Error('Photo unavailable');const blob=await response.blob();if(version!==loadVersion)return;const url=URL.createObjectURL(blob);photoUrls.push(url);const img=document.createElement('img');img.src=url;img.alt=report.kind+' photo';const link=document.createElement('a');link.href=url;link.target='_blank';link.rel='noopener';link.append(img);document.querySelector('[data-photos="'+report.id+'"]')?.append(link);}catch{if(version===loadVersion){const note=document.createElement('span');note.textContent='Photo could not be loaded. Refresh to retry.';document.querySelector('[data-photos="'+report.id+'"]')?.append(note);}}}}}
function render(data,version){
 renderResponsibilities(data);
 const a=data.attendance;
 $('metrics').innerHTML=[['Assigned staff',a.total],['Present',a.present],[$('day').value<today?'Absent':'Not checked in',a.not_checked_in],['Weekly off',a.weekly_off],['On leave',a.leave]].map(([label,value])=>'<div class="metric"><strong>'+value+'</strong><span>'+label+'</span></div>').join('');
 $('reports').innerHTML=data.reports.map(r=>{const d=r.details;return '<article class="record"><header><div><h3>'+esc(r.kind)+'</h3><small>'+esc(r.submitted_by)+' · Submitted '+esc(new Date(r.submitted_at+'+05:30').toLocaleString('en-IN'))+'</small></div><span class="pill">'+esc(d.event_time)+'</span></header><p>Cleanliness: '+esc(d.cleanliness)+'</p><div class="chips">'+Object.entries(checkLabels).filter(([key])=>r.kind==='Closing'||!['power_off','locked'].includes(key)).map(([key,label])=>'<span class="'+(d[key]?'':'failed')+'">'+esc(label)+': '+(d[key]?'OK':'Needs attention')+'</span>').join('')+'</div>'+(d.notes?'<p>'+esc(d.notes)+'</p>':'')+'<div class="photos" data-photos="'+r.id+'"></div></article>';}).join('')||'<p class="empty">No updates for this date. Submit the first daily update.</p>';
 $('issueCount').textContent=data.complaints.filter(c=>c.status!=='Resolved').length||'';
 $('issues').innerHTML=data.complaints.map(c=>'<article class="record"><header><div><h3>#'+c.id+' · '+esc(c.title)+'</h3><small>'+esc(c.submitted_by)+' · '+esc(new Date(c.created_at+'+05:30').toLocaleString('en-IN'))+'</small></div><span class="pill">'+esc(c.priority)+' · '+esc(c.status)+'</span></header><p>'+esc(c.description)+'</p>'+(canManage?'<form class="issue-edit" data-id="'+c.id+'"><label>Status<select name="status">'+['Open','In progress','Resolved'].map(s=>'<option'+(s===c.status?' selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Resolution / progress note<textarea name="resolution" maxlength="2000" rows="1">'+esc(c.resolution)+'</textarea></label><button type="submit">Save progress</button></form>':c.resolution?'<p>Resolution: '+esc(c.resolution)+'</p>':'')+'</article>').join('')||'<p class="empty">No complaints raised for this outlet.</p>';
 void renderPhotos(data.reports,version);
}
async function load(){const version=++loadVersion;loading=true;setFormState();releasePhotos();$('metrics').replaceChildren();$('reports').innerHTML='<p class="empty">Loading updates…</p>';$('issues').replaceChildren();$('issueCount').textContent='';
 if(!$('outlet').value){loading=false;setFormState();message('No active outlet is assigned to your account. Ask your administrator to assign an outlet.',true);return;}
 try{const data=await api('/dashboard?store_id='+encodeURIComponent($('outlet').value)+'&day='+encodeURIComponent($('day').value));if(version!==loadVersion)return;render(data,version);void loadOverview();message($('day').value!==today?'Viewing history. Select today to submit an update.':'');}catch(error){if(version===loadVersion){$('reports').innerHTML='<p class="empty">Could not load reports. Use Refresh to retry.</p>';message(error.message,true);}}finally{if(version===loadVersion){loading=false;setFormState();}}
}
async function openCamera(facing,exact=false){
 // Release the device without dismissing the overlay while switching cameras.
 const version=++cameraVersion;releaseCameraStream();
 const next=await navigator.mediaDevices.getUserMedia({video:{facingMode:exact?{exact:facing}:{ideal:facing},width:{ideal:1280}},audio:false});
 if(version!==cameraVersion){next.getTracks().forEach(track=>track.stop());return false;}
 stream=next;cameraFacing=next.getVideoTracks?.()[0]?.getSettings?.().facingMode||facing;
 $('camera').srcObject=stream;$('cameraArea').hidden=false;await $('camera').play();
 return true;
}
$('startCamera').onclick=async()=>{
 if(cameraBusy)return;cameraBusy=true;$('startCamera').disabled=true;
 try{
  if(photos.length>=4)throw new Error('You can attach up to 4 photos. Remove one to capture another.');
  if(!navigator.mediaDevices?.getUserMedia)throw new Error('Camera is unavailable. Open this page using HTTPS or localhost.');
  $('cameraStatus').textContent='';await openCamera(cameraFacing);
 }catch(error){stopCamera();message(error.name==='NotAllowedError'?'Camera permission was denied. Allow it in your browser settings and try again.':error.message,true);}
 finally{cameraBusy=false;$('startCamera').disabled=false;}
};
$('switchCamera').onclick=async()=>{
 if(cameraBusy||!stream)return;
 cameraBusy=true;$('switchCamera').disabled=true;$('takePhoto').disabled=true;
 const previous=cameraFacing;let switchVersion;
 try{
  $('cameraStatus').textContent='';
  const switching=openCamera(previous==='environment'?'user':'environment',true);switchVersion=cameraVersion;await switching;
 }catch(error){
  const failedVersion=cameraVersion;
  // Closing the camera while a switch is pending must not reopen it.
  if(failedVersion!==switchVersion)return;
  try{
   if(await openCamera(previous))$('cameraStatus').textContent='Other camera unavailable. Using the previous camera.';
  }catch{stopCamera();message('Could not switch camera. Open the camera and try again.',true);}
 }finally{cameraBusy=false;$('switchCamera').disabled=false;$('takePhoto').disabled=false;}
};
$('stopCamera').onclick=stopCamera;
$('takePhoto').onclick=()=>{const video=$('camera');if(!stream||!video.videoWidth){message('Wait for the camera preview before capturing.',true);return;}if(photos.length>=4){message('Maximum 4 photos per update.',true);return;}const canvas=document.createElement('canvas');const scale=Math.min(1,1280/video.videoWidth);canvas.width=video.videoWidth*scale;canvas.height=video.videoHeight*scale;canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);if(!photos.length)photoCapturedAt=Date.now();photos.push(canvas.toDataURL('image/jpeg',.8));renderPreviews();message('Photo captured. You can capture another or submit your update.');if(photos.length===4)stopCamera();};
$('reportForm').addEventListener('change',event=>{if(event.target?.name==='kind'){photos=[];photoCapturedAt=0;renderPreviews();stopCamera();}$('closingChecks').hidden=new FormData($('reportForm')).get('kind')!=='Closing';});
$('reportForm').onsubmit=async event=>{event.preventDefault();if(saving)return;if(!photos.length){message('Capture at least one live photo before submitting.',true);return;}if(Date.now()-photoCapturedAt>5*60*1000){photos=[];renderPreviews();message('Photos expired. Capture fresh live photos before submitting.',true);return;}const form=new FormData(event.currentTarget),body={store_id:Number($('outlet').value),kind:form.get('kind'),event_time:form.get('event_time'),cleanliness:form.get('cleanliness'),notes:form.get('notes'),photos:[...photos]};Object.keys(checkLabels).forEach(key=>body[key]=form.has(key));saving=true;setFormState();try{const result=await api('/reports',{method:'POST',body:JSON.stringify(body)});photos=[];renderPreviews();stopCamera();$('reportForm').reset();$('closingChecks').hidden=true;setTime();today=result.day;$('day').value=today;await load();showTab('history');message('Update saved successfully.');}catch(error){message(error.message,true);}finally{saving=false;setFormState();}};
$('complaintForm').onsubmit=async event=>{event.preventDefault();if(saving)return;const form=new FormData(event.currentTarget);saving=true;setFormState();try{await api('/complaints',{method:'POST',body:JSON.stringify({store_id:Number($('outlet').value),title:form.get('title'),priority:form.get('priority'),description:form.get('description')})});$('complaintForm').reset();await load();message('Complaint raised successfully.');}catch(error){message(error.message,true);}finally{saving=false;setFormState();}};
$('issues').addEventListener('submit',async event=>{if(!event.target.matches('.issue-edit'))return;event.preventDefault();const form=new FormData(event.target),button=event.target.querySelector('button');button.disabled=true;try{await api('/complaints/'+event.target.dataset.id,{method:'PATCH',body:JSON.stringify({status:form.get('status'),resolution:form.get('resolution')})});await load();message('Complaint progress saved.');}catch(error){message(error.message,true);}finally{button.disabled=false;}});
function setTime(){$('eventTime').value=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());}
$('outlet').onchange=()=>{photos=[];renderPreviews();stopCamera();void load();};$('day').onchange=()=>{photos=[];photoCapturedAt=0;renderPreviews();stopCamera();void load();void loadOverview();};$('refresh').onclick=()=>void load();document.querySelectorAll('[data-tab]').forEach(button=>button.onclick=()=>showTab(button.dataset.tab));window.addEventListener('pagehide',()=>{stopCamera();releasePhotos();});document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCamera();});

async function loadOverview(){
 if(!isLeadership)return;
 const version=++overviewVersion;
 $('overviewStatus').textContent='Loading manager updates...';
 try{
  const data=await api('/overview?day='+encodeURIComponent($('day').value));
  if(version!==overviewVersion)return;
  const outlets=data.outlets, kinds=['Opening','Display','Cleanliness','Closing'];
  $('overviewMetrics').innerHTML=[['Active outlets',outlets.length],['Outlets reporting',outlets.filter(o=>o.reports.length).length],['Awaiting updates',outlets.filter(o=>!o.reports.length).length],['Open complaints',outlets.reduce((n,o)=>n+o.complaints.filter(c=>c.status!=='Resolved').length,0)]].map(([label,value])=>'<div class="metric"><strong>'+value+'</strong><span>'+label+'</span></div>').join('');
  $('outletCards').innerHTML=outlets.map(o=>'<article class="outlet-card"><div class="outlet-heading"><span class="outlet-monogram" aria-hidden="true">'+esc(o.name.slice(0,2).toUpperCase())+'</span><div><h3>'+esc(o.name)+'</h3><span class="outlet-subtitle">Outlet operations</span></div></div><div class="completion"><div><span>Daily checks</span><b>'+kinds.filter(k=>o.reports.some(r=>r.kind===k)).length+' / 4 complete</b></div><progress max="4" value="'+kinds.filter(k=>o.reports.some(r=>r.kind===k)).length+'" aria-label="Completed daily checks"></progress></div><p><b>Managers:</b> '+(o.managers.map(m=>esc(m.name)+' ('+esc(m.role)+')').join(', ')||'No manager assigned')+'</p><div class="assigned-team-summary">'+['Opening','Closing'].map(kind=>'<p><b>'+kind+' team:</b> '+((o.employees||[]).filter(e=>(o.responsibilities?.[kind]||[]).includes(e.id)).map(e=>esc(e.name)).join(', ')||'Not assigned')+'</p>').join('')+'</div><div class="chips">'+kinds.map(k=>'<span class="'+(o.reports.some(r=>r.kind===k)?'':'failed')+'">'+k+': '+(o.reports.some(r=>r.kind===k)?'Submitted':'Pending')+'</span>').join('')+'</div><div class="outlet-attendance" aria-label="Outlet attendance"><div class="attendance-present"><strong>'+o.attendance.present+'</strong><span>Present</span></div><div class="attendance-absent"><strong>'+o.attendance.not_checked_in+'</strong><span>'+($('day').value<today?'Absent':'Not checked in')+'</span></div></div><p class="attendance-detail">Total staff: '+o.attendance.total+' &middot; Weekly off: '+o.attendance.weekly_off+' &middot; Leave: '+o.attendance.leave+'</p><p>'+o.complaints.filter(c=>c.status!=='Resolved').length+' open complaints</p><p>Latest update: '+(o.reports.length?esc(o.reports[0].submitted_by)+' ? '+esc(o.reports[0].kind):'Awaiting manager submission')+'</p><button type="button" data-review-outlet="'+o.id+'">Review outlet</button></article>').join('')||'<p>No active outlets.</p>';
  $('overviewStatus').textContent='Showing '+data.day+' ? Updated '+new Date().toLocaleTimeString('en-IN');
 }catch(error){if(version===overviewVersion)$('overviewStatus').textContent='Could not load overview: '+error.message;}
}
$('overviewRefresh').onclick=()=>void loadOverview();
$('outletCards').addEventListener('click',event=>{const button=event.target.closest('[data-review-outlet]');if(!button)return;$('outlet').value=button.dataset.reviewOutlet;showTab('history');void load();$('reports').scrollIntoView?.({behavior:'smooth',block:'start'});});


function renderResponsibilities(data){
 $('responsibilityPanel').hidden=!canManage;
 const employees=data.employees||[],teams=data.responsibilities||{Opening:[],Closing:[]};
 $('responsibilityForm').hidden=!canManage;$('managerPhotoActions').hidden=!canManage&&!(data.my_responsibilities||[]).length;$('managerOpeningPhoto').hidden=!canManage&&!(data.my_responsibilities||[]).includes('Opening');$('managerClosingPhoto').hidden=!canManage&&!(data.my_responsibilities||[]).includes('Closing');$('uploadDisplayPhoto').hidden=!canManage;
 const duties=data.my_responsibilities||[];
 const choices=Array.from(document.querySelectorAll('#reportForm input[name="kind"]'));
 choices.forEach(input=>{input.disabled=!canManage&&['Opening','Closing'].includes(input.value)&&(teams[input.value]||[]).length>0&&!duties.includes(input.value);});
 const selected=choices.find(input=>input.checked);
 if(!canManage&&duties.length){const duty=choices.find(input=>input.value===duties[0]);if(duty&&(!selected||selected.disabled||!duties.includes(selected.value))){choices.forEach(input=>input.checked=input===duty);$('closingChecks').hidden=duty.value!=='Closing';}}
 else if(selected?.disabled){const available=choices.find(input=>!input.disabled);if(available){choices.forEach(input=>input.checked=input===available);$('closingChecks').hidden=available.value!=='Closing';}}
 $('dutySelect').innerHTML=choices.filter(input=>!input.disabled).map(input=>'<option value="'+input.value+'"'+(input.checked?' selected':'')+'>'+input.value+'</option>').join('');


 $('myResponsibilities').textContent=(data.my_responsibilities||[]).length?'Your responsibilities: '+data.my_responsibilities.join(' and ')+'. Open Daily updates, choose your check and capture photos.':'You have no opening or closing responsibility assigned.';
 for(const [kind,id] of [['Opening','openingTeam'],['Closing','closingTeam']]){
  $(kind.toLowerCase()+'Selection').textContent=employees.filter(e=>teams[kind].includes(e.id)).map(e=>e.name).join(', ')||'Select employees';
  $(id).innerHTML=employees.map(e=>'<label><input type="checkbox" name="'+kind.toLowerCase()+'" value="'+e.id+'"'+(teams[kind].includes(e.id)?' checked':'')+'><span>'+esc(e.name)+'</span></label>').join('')||'<p>No active employees in this outlet.</p>';
 }
 $('assignedTeams').replaceChildren();
}
document.addEventListener('click',event=>{
 document.querySelectorAll('.employee-dropdown[open]').forEach(dropdown=>{
  const inside=dropdown.contains(event.target);
  const empty=!dropdown.querySelector('.assignment-list input');
  if(!inside||empty){
   dropdown.open=false;
   // Prevent the summary's default action from reopening an empty dropdown.
   if(inside&&empty)event.preventDefault();
  }
 });
},true);
document.addEventListener('keydown',event=>{
 if(event.key!=='Escape')return;
 if(!$('cameraArea').hidden)stopCamera();
 document.querySelectorAll('.employee-dropdown[open]').forEach(dropdown=>{
  dropdown.open=false;
  if(dropdown.contains(document.activeElement))dropdown.querySelector('summary').focus();
 });
});
$('responsibilityForm').addEventListener('change',()=>{for(const kind of ['opening','closing']){const selected=Array.from(document.querySelectorAll('#'+kind+'Team input:checked'));$(kind+'Selection').textContent=selected.map(input=>input.closest('label').querySelector('span').textContent).join(', ')||'Select employees';}});
$('responsibilityForm').onsubmit=async event=>{
 event.preventDefault();if(saving||loading||!canManage)return;
 const form=new FormData(event.currentTarget),body={opening:form.getAll('opening').map(Number),closing:form.getAll('closing').map(Number)};
 saving=true;setFormState();
 try{await api('/responsibilities/'+encodeURIComponent($('outlet').value),{method:'PUT',body:JSON.stringify(body)});await load();message('Opening and closing responsibilities saved.');}
 catch(error){message(error.message,true);}finally{saving=false;setFormState();}
};

async function managerCapture(kind){if(loading||saving||$('day').value!==today)return;const choice=Array.from(document.querySelectorAll('#reportForm input[name="kind"]')).find(input=>input.value===kind);if(!choice||choice.disabled)return;showTab('daily');$('dutySelect').value=kind;$('dutySelect').onchange();$('daily').scrollIntoView?.({behavior:'smooth',block:'start'});await $('startCamera').onclick();}
$('managerOpeningPhoto').onclick=()=>managerCapture('Opening');
$('managerClosingPhoto').onclick=()=>managerCapture('Closing');
$('dutySelect').onchange=()=>{const kind=$('dutySelect').value;document.querySelectorAll('#reportForm input[name="kind"]').forEach(input=>input.checked=input.value===kind);photos=[];photoCapturedAt=0;renderPreviews();stopCamera();$('closingChecks').hidden=kind!=='Closing';};
$('uploadDisplayPhoto').onclick=()=>managerCapture('Display');
async function init(){setFormState();setTime();try{const data=await api('/bootstrap');today=data.today;canManage=data.can_manage;isLeadership=Boolean(data.is_leadership);$('leadership').hidden=!isLeadership;$('dashboardTitle').textContent=isLeadership?data.role+' Dashboard':'Manager Dashboard';$('dashboardIntro').textContent=isLeadership?'Review manager submissions and outlet readiness in one place.':'';$('dashboardIntro').hidden=!isLeadership;if(isLeadership)showTab('history');$('todayLabel').textContent='Today · '+today;$('day').value=today;$('day').max=today;$('outlet').innerHTML=data.stores.map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join('')||'<option value="">No assigned outlet</option>';$('outlet').disabled=false;await load();await loadOverview();}catch(error){message(error.message,true);}}
void init();
})();
