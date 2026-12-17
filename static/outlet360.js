(() => {
'use strict';
const $ = id => document.getElementById(id);
const token = localStorage.getItem('token');
if (!token) { location.replace(appUrl('/login')); return; }
$('homeLink').href = appUrl('/home');
let overviewFilter=0, isAccountsManager=false;
let isLeadership=false, overviewVersion=0, completedChecks=new Set(), visibleReports=[];
let photoCapturedAt=0, cameraFacing='environment', cameraVersion=0, cameraBusy=false;
let today='', canManage=false, stream=null, photos=[], photoUrls=[], loadVersion=0, loading=true, saving=false;
const checkLabels={led_working:'LEDs / demos',products_arranged:'Product arrangement',price_tags:'Price tags',entrance_clean:'Entrance',counters_clean:'Counters',floor_clean:'Floor',power_off:'Power off',locked:'Outlet locked'};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const upperName=value=>String(value??'').toUpperCase();
function message(text,error=false){$('message').textContent=text;$('message').classList.toggle('error',error);}
async function api(path,options={}) {
 const response=await fetch('/api/outlet360'+path,{cache:'no-store',...options,headers:{Authorization:'Bearer '+token,...(options.body?{'Content-Type':'application/json'}:{}),...options.headers}});
 if(!response.ok){let data={};try{data=await response.json();}catch{}throw new Error(typeof data.detail==='string'?data.detail:'Unable to save or load. Check the fields and try again.');}
 return response.json();
}
function captureBarrier(kind){
 if(completedChecks.has('Closing'))return 'Closing is completed. No more daily photos can be captured today.';
 if(isAccountsManager&&!['Opening','Closing'].includes(kind))return 'Accounts Manager can submit only Opening and Closing.';
 if(kind==='Display'&&!completedChecks.has('Opening'))return 'Submit Opening before capturing Display photos.';
 if(kind==='Closing'&&!completedChecks.has(isAccountsManager?'Opening':'Display'))return isAccountsManager?'Submit Opening before capturing Closing photos.':'Submit Display before capturing Closing photos.';
 return '';
}
function setFormState(){const unavailable=loading||saving||!$('outlet').value;$('reportFields').disabled=unavailable||$('day').value!==today;$('complaintFields').disabled=unavailable;$('outlet').disabled=saving;$('day').disabled=saving;$('overviewDay').disabled=saving;$('outletReviewDay').disabled=saving;$('refresh').disabled=saving;$('responsibilityFields').disabled=unavailable;$('uploadDisplayPhoto').disabled=unavailable||$('day').value!==today||!!captureBarrier('Display');$('managerOpeningPhoto').disabled=unavailable||$('day').value!==today||completedChecks.has('Opening');$('managerClosingPhoto').disabled=unavailable||$('day').value!==today||!!captureBarrier('Closing');}
function setCheckVisibility(kind){
 const closing=kind==='Closing';
 $('closingChecks').hidden=!closing;
 $('googleReviewFields').hidden=isAccountsManager||kind!=='Opening';
 $('accountOpeningChecks').hidden=!isAccountsManager||kind!=='Opening';
 $('generalChecks').hidden=isAccountsManager||closing||kind==='Display';
 $('cleanlinessField').hidden=isAccountsManager||closing;
}
function releaseCameraStream(){if(stream)stream.getTracks().forEach(track=>track.stop());stream=null;$('camera').srcObject=null;}
function stopCamera(){cameraVersion++;releaseCameraStream();$('cameraArea').hidden=true;}
function showTab(name){$('viewSubmittedReports').textContent=name==='history'?'Hide':'View';$('viewSubmittedReports').setAttribute('aria-expanded',String(name==='history'));document.querySelectorAll('.tab-panel').forEach(p=>p.hidden=p.id!==name);document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===name)));if(name!=='daily')stopCamera();}
function photoLimit(){return ['Opening','Closing'].includes($('dutySelect').value||'Opening')?1:4;}
function renderPreviews(){$('addDisplayPhoto').hidden=$('dutySelect').value!=='Display'||photos.length===0||photos.length>=4;const container=$('previews');container.replaceChildren();photos.forEach((src,index)=>{const wrapper=document.createElement('div');wrapper.className='photo';const img=document.createElement('img');img.src=src;img.alt='Captured outlet photo '+(index+1);const remove=document.createElement('button');remove.type='button';remove.textContent='Remove photo';remove.onclick=()=>{photos.splice(index,1);renderPreviews();};wrapper.append(img);if($('dutySelect').value==='Display'){const rotate=document.createElement('button');rotate.type='button';rotate.className='rotate-photo';rotate.textContent='↻ Rotate';rotate.ariaLabel='Rotate photo '+(index+1)+' clockwise';rotate.onclick=()=>{if(!img.naturalWidth||saving)return;const canvas=document.createElement('canvas');canvas.width=img.naturalHeight;canvas.height=img.naturalWidth;const context=canvas.getContext('2d');context.translate(canvas.width,0);context.rotate(Math.PI/2);context.drawImage(img,0,0);photos[index]=canvas.toDataURL('image/jpeg',.92);renderPreviews();};wrapper.append(rotate);}wrapper.append(remove);container.append(wrapper);});}
function openPhotoViewer(url,title){
 $('photoViewerImage').src=url;$('photoViewerImage').alt=title;$('photoViewerTitle').textContent=title;
 $('photoViewer').showModal();$('closePhotoViewer').focus();
}
function closePhotoViewer(){
 if($('photoViewer').open)$('photoViewer').close();
 $('photoViewerImage').removeAttribute?.('src');
}
$('closePhotoViewer').onclick=closePhotoViewer;
$('photoViewer').addEventListener('click',event=>{if(event.target===$('photoViewer'))closePhotoViewer();});
$('photoViewer').addEventListener('cancel',event=>{event.preventDefault();closePhotoViewer();});
function releasePhotos(){closePhotoViewer();photoUrls.forEach(URL.revokeObjectURL);photoUrls=[];}
async function renderPhotos(reports,version){for(const report of reports){for(const id of report.photos){try{const response=await fetch('/api/outlet360/photos/'+id,{headers:{Authorization:'Bearer '+token}});if(!response.ok)throw new Error('Photo unavailable');const blob=await response.blob();if(version!==loadVersion)return;const url=URL.createObjectURL(blob);photoUrls.push(url);const img=document.createElement('img');img.src=url;img.alt=report.kind+' photo';const link=document.createElement('a');link.href=url;link.setAttribute('aria-label','View '+report.kind+' photo');link.onclick=event=>{event.preventDefault();openPhotoViewer(url,report.kind+' photo');};link.append(img);document.querySelector('[data-photos="'+report.id+'"]')?.append(link);}catch{if(version===loadVersion){const note=document.createElement('span');note.textContent='Photo could not be loaded. Refresh to retry.';document.querySelector('[data-photos="'+report.id+'"]')?.append(note);}}}}}
function validReviewCounts(body){
 const valid=Number.isInteger(body.successful_reviews)&&Number.isInteger(body.total_customer_visits)&&body.successful_reviews>=0&&body.total_customer_visits>=body.successful_reviews;
 if(!valid)message('Enter whole numbers of zero or more. Successful reviews cannot exceed total customer visits.',true);
 return valid;
}
function reviewSummary(report){
 const d=report.details;
 if(isAccountsManager||d.report_profile==='accounts_manager'||report.kind!=='Opening'||d.successful_reviews===undefined)return '';
 const rate=d.total_customer_visits>0?Math.min(100,Math.round(d.successful_reviews/d.total_customer_visits*100)):0;
 return '<div class="review-summary"><div class="review-summary-heading"><strong><span class="review-star" aria-hidden="true">&#9733;</span> Google Review</strong><span class="review-rate">'+rate+'% conversion</span></div><div class="review-stat-grid"><div class="review-stat review-stat-success"><span>Successful reviews</span><b>'+esc(d.successful_reviews)+'</b></div><div class="review-stat"><span>Total customer visits</span><b>'+esc(d.total_customer_visits)+'</b></div></div><div class="review-progress" role="meter" aria-label="Customer visits converted to reviews" aria-valuemin="0" aria-valuemax="100" aria-valuenow="'+rate+'"><span style="width:'+rate+'%"></span></div></div>';
}
function reviewEditFields(report){
 if(isAccountsManager||report.details.report_profile==='accounts_manager'||report.kind!=='Opening')return '';
 return '<section class="google-review-fields"><h3>Google Review</h3><div class="two-col"><label>Successful reviews<input name="successful_reviews" type="number" min="0" step="1" inputmode="numeric" value="'+esc(report.details.successful_reviews??0)+'"></label><label>Total customer visits<input name="total_customer_visits" type="number" min="0" step="1" inputmode="numeric" value="'+esc(report.details.total_customer_visits??0)+'"></label></div></section>';
}
function reportChecks(report){
 const d=report.details;
 if(report.kind==='Display')return '';
 const checks=report.kind==='Opening'&&(isAccountsManager||d.report_profile==='accounts_manager')?[['cleanliness','Cleanliness']]:report.kind==='Closing'?[['power_off','Power off'],['locked','Outlet locked']]:[['entrance_clean','Entrance'],['floor_clean','Floor'],['counters_clean','Counter'],['cleanliness','Cleanliness'],['products_arranged','Product arrangement'],['led_working','LEDs'],['price_tags','Price tags']];
 return checks.map(([key,label])=>{const ok=key==='cleanliness'?d.cleanliness==='Good':!!d[key];return '<span class="'+(ok?'':'failed')+'" aria-label="'+esc(label+': '+(ok?'OK':'Needs attention'))+'"><b class="check-label">'+esc(label)+'</b></span>';}).join('');
}
function submissionDate(report){
 const value=report.submitted_at;
 return new Date(/[zZ]$|[+-]\d{2}:\d{2}$/.test(value)?value:value+'+05:30');
}
function render(data,version){
 visibleReports=data.reports;
 renderResponsibilities(data);
 const a=data.attendance;
 $('metrics').innerHTML=[['Assigned staff',a.total],['Present',a.present],[$('day').value<today?'Absent':'Not checked in',a.not_checked_in],['Weekly off',a.weekly_off],['On leave',a.leave]].map(([label,value])=>'<div class="metric"><strong>'+value+'</strong><span>'+label+'</span></div>').join('');
 const reportMeta=r=>'<div class="history-meta"><small>'+esc(upperName(r.submitted_by))+' &middot; Submitted '+esc(submissionDate(r).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:true}))+'</small>'+(r.can_edit?'<button type="button" class="report-edit-button" data-edit-report="'+r.id+'" aria-label="Edit '+esc(r.kind)+' details">Edit</button>':'')+'</div>';
 const renderReport=r=>{const d=r.details;return '<article class="record">'+(['Opening','Display','Closing'].includes(r.kind)?'':'<header><h3>'+esc(r.kind)+'</h3>'+reportMeta(r)+'</header>')+'<div class="chips">'+reportChecks(r)+'</div>'+(d.notes?'<p>'+esc(d.notes)+'</p>':'')+reviewSummary(r)+'<div class="photos" data-photos="'+r.id+'"></div><div class="report-editor" data-editor="'+r.id+'" hidden></div></article>';};
 const historyKinds=isAccountsManager?['Opening','Closing']:['Opening','Display','Closing'];
 const hasDaily=data.reports.some(r=>historyKinds.includes(r.kind));
 const daily=hasDaily?'<div class="opening-closing-history">'+historyKinds.map(kind=>'<section class="history-half history-'+kind.toLowerCase()+'" aria-label="'+kind+' reports"><div class="history-column-title"><h3>'+kind+'</h3>'+ (data.reports.find(r=>r.kind===kind)?reportMeta(data.reports.find(r=>r.kind===kind)):'<span class="history-pending">Pending</span>')+'</div>'+ (data.reports.filter(r=>r.kind===kind).slice(0,kind==='Display'?undefined:1).map(renderReport).join('')||'<p class="empty">'+kind+': Pending</p>')+'</section>').join('')+'</div>':'';
 $('reports').innerHTML=daily+data.reports.filter(r=>!isAccountsManager&&!historyKinds.includes(r.kind)).map(renderReport).join('')||'<p class="empty">No updates for this date. Submit the first daily update.</p>';
 $('issueCount').textContent=data.complaints.filter(c=>c.status!=='Resolved').length||'';
 $('issues').innerHTML=data.complaints.map(c=>'<article class="record"><header><div><h3>#'+c.id+' · '+esc(c.title)+'</h3><small>'+esc(upperName(c.submitted_by))+' · '+esc(new Date(c.created_at+'+05:30').toLocaleString('en-IN'))+'</small></div><span class="pill">'+esc(c.priority)+' · '+esc(c.status)+'</span></header><p>'+esc(c.description)+'</p>'+(canManage?'<form class="issue-edit" data-id="'+c.id+'"><label>Status<select name="status">'+['Open','In progress','Resolved'].map(s=>'<option'+(s===c.status?' selected':'')+'>'+s+'</option>').join('')+'</select></label><label>Resolution / progress note<textarea name="resolution" maxlength="2000" rows="1">'+esc(c.resolution)+'</textarea></label><button type="submit">Save progress</button></form>':c.resolution?'<p>Resolution: '+esc(c.resolution)+'</p>':'')+'</article>').join('')||'<p class="empty">No complaints raised for this outlet.</p>';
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
 if(captureBarrier($('dutySelect').value||'Opening')){message(captureBarrier($('dutySelect').value||'Opening'),true);return;}if(cameraBusy)return;cameraBusy=true;$('startCamera').disabled=true;
 try{
  if(photos.length>=photoLimit())throw new Error('Maximum '+photoLimit()+' photo'+(photoLimit()===1?'':'s')+' for this update. Remove a photo to capture another.');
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
$('addDisplayPhoto').onclick=()=>{if($('dutySelect').value==='Display'&&photos.length>0&&photos.length<4&&!loading&&!saving&&$('day').value===today)return $('startCamera').onclick();};
$('takePhoto').onclick=()=>{const video=$('camera');if(!stream||!video.videoWidth){message('Wait for the camera preview before capturing.',true);return;}if(photos.length>=photoLimit()){message('Maximum '+photoLimit()+' photo'+(photoLimit()===1?'':'s')+' for this update.',true);return;}const canvas=document.createElement('canvas');const scale=Math.min(1,1280/video.videoWidth);canvas.width=video.videoWidth*scale;canvas.height=video.videoHeight*scale;canvas.getContext('2d').drawImage(video,0,0,canvas.width,canvas.height);if(!photos.length)photoCapturedAt=Date.now();photos.push(canvas.toDataURL('image/jpeg',.8));renderPreviews();stopCamera();message($('dutySelect').value==='Display'&&photos.length<4?'Photo attached. Use + Add photo to capture another, or submit your update.':'Photo captured and attached. You can submit your update.');};
$('reportForm').addEventListener('change',event=>{if(event.target?.name==='kind'){photos=[];photoCapturedAt=0;renderPreviews();stopCamera();}setCheckVisibility(new FormData($('reportForm')).get('kind'));});
$('reportForm').onsubmit=async event=>{event.preventDefault();if(saving)return;const barrier=captureBarrier(new FormData(event.currentTarget).get('kind'));if(barrier){message(barrier,true);return;}if(completedChecks.has(new FormData(event.currentTarget).get('kind'))){message('This check has already been submitted for this outlet today.',true);return;}if(!photos.length){message('Capture at least one live photo before submitting.',true);return;}if(Date.now()-photoCapturedAt>5*60*1000){photos=[];renderPreviews();message('Photos expired. Capture fresh live photos before submitting.',true);return;}const form=new FormData(event.currentTarget),body={store_id:Number($('outlet').value),kind:form.get('kind'),event_time:form.get('event_time'),cleanliness:isAccountsManager?(form.has('account_cleanliness')?'Good':'Poor'):form.get('cleanliness'),notes:form.get('notes'),photos:[...photos],photo_captured_at:new Date(photoCapturedAt).toISOString()};if(body.kind==='Opening'){body.successful_reviews=Number(form.get('successful_reviews')||0);body.total_customer_visits=Number(form.get('total_customer_visits')||0);if(!validReviewCounts(body))return;}Object.keys(checkLabels).forEach(key=>body[key]=form.has(key));saving=true;setFormState();try{const result=await api('/reports',{method:'POST',body:JSON.stringify(body)});photos=[];renderPreviews();stopCamera();$('reportForm').reset();setCheckVisibility('Opening');setTime();today=result.day;$('day').value=today;await load();showTab('history');message('Update saved successfully.');}catch(error){message(error.message,true);}finally{saving=false;setFormState();}};
$('complaintForm').onsubmit=async event=>{event.preventDefault();if(saving)return;const form=new FormData(event.currentTarget);saving=true;setFormState();try{await api('/complaints',{method:'POST',body:JSON.stringify({store_id:Number($('outlet').value),title:form.get('title'),priority:form.get('priority'),description:form.get('description')})});$('complaintForm').reset();await load();message('Complaint raised successfully.');}catch(error){message(error.message,true);}finally{saving=false;setFormState();}};
$('issues').addEventListener('submit',async event=>{if(!event.target.matches('.issue-edit'))return;event.preventDefault();const form=new FormData(event.target),button=event.target.querySelector('button');button.disabled=true;try{await api('/complaints/'+event.target.dataset.id,{method:'PATCH',body:JSON.stringify({status:form.get('status'),resolution:form.get('resolution')})});await load();message('Complaint progress saved.');}catch(error){message(error.message,true);}finally{button.disabled=false;}});
function setTime(){$('eventTime').value=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:false}).format(new Date());}
$('outlet').onchange=()=>{photos=[];renderPreviews();stopCamera();void load();};$('day').onchange=()=>{$('outletReviewDay').value=$('day').value;$('overviewDay').value=$('day').value;photos=[];photoCapturedAt=0;renderPreviews();stopCamera();void load();void loadOverview();};$('refresh').onclick=()=>void load();document.querySelectorAll('[data-tab]').forEach(button=>button.onclick=()=>showTab(button.dataset.tab));window.addEventListener('pagehide',()=>{stopCamera();releasePhotos();});document.addEventListener('visibilitychange',()=>{if(document.hidden)stopCamera();});

function reportStatus(report){
 if(!report)return 'Pending';
 const captured=report.details?.photo_captured_at;
 if(captured){const date=new Date(captured);if(!Number.isNaN(date.getTime()))return date.toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true});}
 const eventTime=report.details?.event_time;
 if(/^([01]\d|2[0-3]):[0-5]\d$/.test(eventTime||''))return new Date('2000-01-01T'+eventTime+':00+05:30').toLocaleTimeString('en-IN',{timeZone:'Asia/Kolkata',hour:'2-digit',minute:'2-digit',hour12:true});
 return 'Submitted';
}

async function loadOverview(){
 if(!isLeadership)return;
 const version=++overviewVersion;
 $('overviewStatus').textContent='Loading manager updates...';
 try{
  const data=await api('/overview?day='+encodeURIComponent($('day').value));
  if(version!==overviewVersion)return;
  const outlets=data.outlets, kinds=['Opening','Display','Closing'];
  $('overviewMetrics').innerHTML=[['Active outlets',outlets.length],['Outlets reporting',outlets.filter(o=>o.reports.length).length],['Awaiting updates',outlets.filter(o=>!o.reports.length).length],['Open complaints',outlets.reduce((n,o)=>n+o.complaints.filter(c=>c.status!=='Resolved').length,0)]].map(([label,value],index)=>'<button type="button" class="metric overview-filter" data-overview-filter="'+index+'" aria-pressed="'+(overviewFilter===index)+'"><strong>'+value+'</strong><span>'+label+'</span></button>').join('');
  const filtered=outlets.filter(o=>overviewFilter===0||overviewFilter===1&&o.reports.length||overviewFilter===2&&!o.reports.length||overviewFilter===3&&o.complaints.some(c=>c.status!=='Resolved'));
  $('outletCards').innerHTML=filtered.map(o=>'<article class="outlet-card"><div class="outlet-heading"><span class="outlet-monogram" aria-hidden="true">'+esc(o.name.slice(0,2).toUpperCase())+'</span><div><h3>'+esc(o.name)+'</h3><span class="outlet-subtitle">Outlet operations</span></div></div><div class="completion"><div><span>Daily checks</span><b>'+kinds.filter(k=>o.reports.some(r=>r.kind===k)).length+' / 3 complete</b></div><progress max="3" value="'+kinds.filter(k=>o.reports.some(r=>r.kind===k)).length+'" aria-label="Completed daily checks"></progress></div><p><b>Managers:</b> '+(o.managers.map(m=>esc(upperName(m.name))).join(', ')||'No manager assigned')+'</p><div class="assigned-team-summary">'+['Opening','Closing'].map(kind=>'<p><b>'+kind+' team:</b> '+((o.employees||[]).filter(e=>(o.responsibilities?.[kind]||[]).includes(e.id)).map(e=>esc(upperName(e.name))).join(', ')||'Not assigned')+'</p>').join('')+'</div><div class="chips">'+kinds.map(k=>'<span class="'+(o.reports.some(r=>r.kind===k)?'':'failed')+'">'+k+': <b class="check-time">'+esc(reportStatus(o.reports.find(r=>r.kind===k)))+'</b></span>').join('')+'</div><div class="outlet-attendance" aria-label="Outlet attendance"><div class="attendance-present"><strong>'+o.attendance.present+'</strong><span>Present</span></div><div class="attendance-absent"><strong>'+o.attendance.not_checked_in+'</strong><span>'+($('day').value<today?'Absent':'Not checked in')+'</span></div></div><p class="attendance-detail">Total staff: '+o.attendance.total+' &middot; Weekly off: '+o.attendance.weekly_off+' &middot; Leave: '+o.attendance.leave+'</p><p>'+o.complaints.filter(c=>c.status!=='Resolved').length+' open complaints</p>'+(overviewFilter===3?'<div class="overview-complaints">'+o.complaints.filter(c=>c.status!=='Resolved').map(c=>'<p><b>'+esc(c.title)+'</b><br><small>'+esc(c.priority)+' &middot; '+esc(c.status)+'</small></p>').join('')+'</div>':'')+'<p>Latest update: '+(o.reports.length?esc(upperName(o.reports[0].submitted_by))+' ? '+esc(o.reports[0].kind):'Awaiting manager submission')+'</p><button type="button" data-review-outlet="'+o.id+'">Review outlet</button></article>').join('')||'<p class="empty">'+['No active outlets.','No outlets have submitted updates for this date.','All active outlets have submitted updates for this date.','No open complaints.'][overviewFilter]+'</p>';
  $('overviewStatus').textContent='';
 }catch(error){if(version===overviewVersion)$('overviewStatus').textContent='Could not load overview: '+error.message;}
}

$('reports').addEventListener('click',event=>{
 const button=event.target.closest('[data-edit-report], [data-cancel-edit]');if(!button)return;
 const id=Number(button.dataset.editReport||button.dataset.cancelEdit),report=visibleReports.find(r=>r.id===id);if(!report?.can_edit)return;
 const editor=document.querySelector('[data-editor="'+id+'"]');if(!editor)return;
 if(button.dataset.cancelEdit){editor.hidden=true;editor.replaceChildren();return;}
 const d=report.details;
 const accountOpening=report.kind==='Opening'&&(isAccountsManager||d.report_profile==='accounts_manager');
 const checks=accountOpening?[]:report.kind==='Display'?[]:report.kind==='Closing'?['power_off','locked']:['entrance_clean','floor_clean','counters_clean','products_arranged','led_working','price_tags'];
 editor.innerHTML='<form class="report-edit-form" data-report-id="'+id+'"><h3>Edit '+esc(report.kind)+' details</h3>'+ (report.kind==='Display'?'':'<label>Check time<input type="time" name="event_time" required value="'+esc(d.event_time)+'"></label>')+(accountOpening?'<div class="checks"><label><input type="checkbox" name="account_cleanliness"'+(d.cleanliness==='Good'?' checked':'')+'>Cleanliness</label></div>':['Closing','Display'].includes(report.kind)?'':'<label>Cleanliness<select name="cleanliness">'+['Good','Poor'].map(v=>'<option'+(v===(d.cleanliness==='Good'?'Good':'Poor')?' selected':'')+'>'+v+'</option>').join('')+'</select></label>')+'<div class="checks">'+checks.map(key=>'<label><input type="checkbox" name="'+key+'"'+(d[key]?' checked':'')+'>'+esc(checkLabels[key])+'</label>').join('')+'</div>'+reviewEditFields(report)+'<label>Notes<textarea name="notes" maxlength="2000" rows="2">'+esc(d.notes)+'</textarea></label><p class="hint">Original photos and submission details are retained.</p><div class="edit-actions"><button type="submit">Save changes</button><button type="button" class="secondary" data-cancel-edit="'+id+'">Cancel</button></div></form>';
 editor.hidden=false;editor.querySelector('input')?.focus();
});
$('reports').addEventListener('submit',async event=>{
 if(!event.target.matches('.report-edit-form'))return;event.preventDefault();if(saving)return;
 const report=visibleReports.find(r=>r.id===Number(event.target.dataset.reportId));if(!report?.can_edit)return;
 const form=new FormData(event.target),body={store_id:Number($('outlet').value),kind:report.kind,event_time:report.kind==='Display'?report.details.event_time:form.get('event_time'),cleanliness:report.kind==='Opening'&&(isAccountsManager||report.details.report_profile==='accounts_manager')?(form.has('account_cleanliness')?'Good':'Poor'):form.get('cleanliness')||report.details.cleanliness,notes:form.get('notes')};
 if(report.kind==='Opening'){body.successful_reviews=Number(form.get('successful_reviews')||0);body.total_customer_visits=Number(form.get('total_customer_visits')||0);if(!validReviewCounts(body))return;}
 Object.keys(checkLabels).forEach(key=>body[key]=report.kind==='Display'?!!report.details[key]:form.has(key));
 saving=true;setFormState();const fields=event.target.querySelectorAll('input,select,textarea,button');fields.forEach(field=>field.disabled=true);
 try{await api('/reports/'+report.id,{method:'PATCH',body:JSON.stringify(body)});await load();message('Report details updated successfully.');}
 catch(error){message(error.message,true);fields.forEach(field=>field.disabled=false);}
 finally{saving=false;setFormState();}
});

$('overviewMetrics').addEventListener('click',event=>{const button=event.target.closest('[data-overview-filter]');if(!button)return;overviewFilter=Number(button.dataset.overviewFilter);void loadOverview();});
$('overviewDay').onchange=()=>{if(saving)return;const day=$('overviewDay').value;if(!/^\d{4}-\d{2}-\d{2}$/.test(day)){ $('overviewDay').value=$('day').value;return;}$('day').value=day;$('day').onchange();};

$('outletReviewDay').oninput=$('outletReviewDay').onchange=()=>{if(saving)return;const day=$('outletReviewDay').value;if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||day>today){$('outletReviewDay').value=$('day').value;return;}if(day===$('day').value)return;$('day').value=day;$('day').onchange();};

let historyWasHidden=true;
function closeOutletReview(){if($('outletReview').open)$('outletReview').close();}
$('closeOutletReview').onclick=closeOutletReview;
$('outletReview').addEventListener('close',()=>{$('historyHome').append($('history'));$('history').hidden=historyWasHidden;});
$('outletReview').addEventListener('click',event=>{if(event.target===$('outletReview'))closeOutletReview();});
$('outletCards').addEventListener('click',event=>{
 const button=event.target.closest('[data-review-outlet]');if(!button)return;
 $('outlet').value=button.dataset.reviewOutlet;
 historyWasHidden=$('history').hidden;
 const card=button.closest?.('.outlet-card');const name=card?.querySelector('h3')?.textContent||'Outlet';
 $('outletReviewTitle').textContent=name;
 $('outletReviewDay').value=$('day').value;$('outletReviewDay').max=today;
 $('outletReviewBody').append($('history'));$('history').hidden=false;
 $('outletReview').showModal();$('closeOutletReview').focus({preventScroll:true});
 void load();
});


function renderResponsibilities(data){
 completedChecks=new Set((data.reports||[]).map(r=>r.kind));
 for(const kind of ['Opening','Closing'])$('manager'+kind+'Photo').textContent=completedChecks.has(kind)?kind+': Completed':kind;
 $('responsibilityPanel').hidden=!canManage&&!(data.my_responsibilities||[]).length;
 const employees=data.employees||[],teams=data.responsibilities||{Opening:[],Closing:[]};
 $('responsibilityForm').hidden=!canManage;$('managerPhotoActions').hidden=!canManage&&!(data.my_responsibilities||[]).length;$('managerOpeningPhoto').hidden=!canManage&&!(data.my_responsibilities||[]).includes('Opening');$('managerClosingPhoto').hidden=!canManage&&!(data.my_responsibilities||[]).includes('Closing');$('uploadDisplayPhoto').hidden=isAccountsManager||!canManage;
 const duties=data.my_responsibilities||[];
 const choices=Array.from(document.querySelectorAll('#reportForm input[name="kind"]'));
 choices.forEach(input=>{input.disabled=!!captureBarrier(input.value)||(['Opening','Closing'].includes(input.value)&&completedChecks.has(input.value))||(!canManage&&['Opening','Closing'].includes(input.value)&&(teams[input.value]||[]).length>0&&!duties.includes(input.value));});
 const selected=choices.find(input=>input.checked);
 if(!canManage&&duties.length){
  const duty=choices.find(input=>!input.disabled&&duties.includes(input.value));
  if(duty&&(!selected||selected.disabled||!duties.includes(selected.value)))choices.forEach(input=>input.checked=input===duty);
 }
 if(!choices.some(input=>input.checked&&!input.disabled)){
  const available=choices.find(input=>!input.disabled);choices.forEach(input=>input.checked=input===available);
 }
 setCheckVisibility(choices.find(input=>input.checked)?.value||'Opening');
 $('dutySelect').innerHTML=choices.filter(input=>!input.disabled).map(input=>'<option value="'+input.value+'"'+(input.checked?' selected':'')+'>'+input.value+'</option>').join('');


 $('myResponsibilities').hidden=canManage;
 $('myResponsibilities').textContent=canManage?'':(data.my_responsibilities||[]).length?'Your responsibilities: '+data.my_responsibilities.join(' and ')+'. Open Daily updates, choose your check and capture photos.':'You have no opening or closing responsibility assigned.';
 for(const [kind,id] of [['Opening','openingTeam'],['Closing','closingTeam']]){
  $(kind.toLowerCase()+'Selection').textContent=employees.filter(e=>teams[kind].includes(e.id)).map(e=>upperName(e.name)).join(', ')||'Select';
  $(id).innerHTML=employees.map(e=>'<label><input type="checkbox" name="'+kind.toLowerCase()+'" value="'+e.id+'"'+(teams[kind].includes(e.id)?' checked':'')+'><span>'+esc(upperName(e.name))+'</span></label>').join('')||'<p>No active employees in this outlet.</p>';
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

async function managerCapture(kind){if(loading||saving||$('day').value!==today||completedChecks.has(kind))return;const choice=Array.from(document.querySelectorAll('#reportForm input[name="kind"]')).find(input=>input.value===kind);if(!choice||choice.disabled)return;showTab('daily');$('dutySelect').value=kind;$('dutySelect').onchange();$('daily').scrollIntoView?.({behavior:'smooth',block:'start'});await $('startCamera').onclick();}
$('managerOpeningPhoto').onclick=()=>managerCapture('Opening');
$('managerClosingPhoto').onclick=()=>managerCapture('Closing');
$('dutySelect').onchange=()=>{const kind=$('dutySelect').value;if(captureBarrier(kind)){message(captureBarrier(kind),true);return;}document.querySelectorAll('#reportForm input[name="kind"]').forEach(input=>input.checked=input.value===kind);photos=[];photoCapturedAt=0;renderPreviews();stopCamera();setCheckVisibility(kind);};
$('uploadDisplayPhoto').onclick=()=>managerCapture('Display');
$('viewSubmittedReports').onclick=()=>{const visible=$('viewSubmittedReports').textContent==='Hide';if(visible){$('history').hidden=true;document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed','false'));$('viewSubmittedReports').textContent='View';$('viewSubmittedReports').setAttribute('aria-expanded','false');}else{showTab('history');$('reports').scrollIntoView?.({behavior:'smooth',block:'start'});}};
async function init(){setFormState();setTime();try{const data=await api('/bootstrap');today=data.today;canManage=data.can_manage;isLeadership=Boolean(data.is_leadership);isAccountsManager=data.role==='AccountsManager';document.body.classList.toggle('accounts-manager',isAccountsManager);$('leadership').hidden=!isLeadership;$('overviewDateLabel').hidden=!isLeadership;$('dashboardTitle').textContent=isLeadership?data.role+' Dashboard':'Manager Dashboard';$('dashboardIntro').textContent=isLeadership?'Review manager submissions and outlet readiness in one place.':'';$('dashboardIntro').hidden=!isLeadership;showTab('history');$('todayLabel').textContent='Today · '+today;$('day').value=today;$('day').max=today;$('overviewDay').value=today;$('overviewDay').max=today;$('outlet').innerHTML=data.stores.map(s=>'<option value="'+s.id+'">'+esc(s.name)+'</option>').join('')||'<option value="">No assigned outlet</option>';$('outlet').disabled=false;await load();await loadOverview();}catch(error){message(error.message,true);}}
void init();
})();
