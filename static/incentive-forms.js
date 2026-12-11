(() => {
'use strict';
const $=id=>document.getElementById(id);
const token=localStorage.getItem('token');
const base=location.pathname==='/erp'||location.pathname.startsWith('/erp/')?'/erp':'';
if(!token){location.replace(base+'/login');return;}
$('backButton').onclick=()=>{if(history.length>1)history.back();else location.replace(base+'/home');};
const parameters=new URL(location.href).searchParams,managementView=parameters.get('view')==='manage';
document.body.classList.toggle('embedded',parameters.get('embedded')==='1');
let plans=[],canManage=false,canReview=false,today='',userName='',busy=false,editing=null,editingEntry=null,entryCache=[],version=0,requestKey=null,offerMediaURL='';
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const selected=()=>plans.find(p=>p.id===Number($('planSelect').value));
function message(text,error=false){$('message').textContent=text;$('message').classList.toggle('error',error);}
async function api(path,options={}){
 const response=await fetch(base+'/api/incentive-forms'+path,{...options,cache:'no-store',headers:{Authorization:'Bearer '+token,...(options.body?{'Content-Type':'application/json'}:{})}});
 if(!response.ok){let data={};try{data=await response.json();}catch{}throw Error(typeof data.detail==='string'?data.detail:Array.isArray(data.detail)?data.detail.map(e=>e.msg).join(' '):'Unable to load or save. Please try again.');}
 return response.json();
}
function setBusy(value){busy=value;$('entryFields').disabled=busy||(!selected()?.active&&!editingEntry);$('planFields').disabled=busy;$('planSelect').disabled=busy||!plans.length;for(const id of ['newPlan','editPlan','refresh','exportEntries'])$(id).disabled=busy;}
function reviewRows(entries){
 entryCache=entries;
 $('entryCount').textContent=entries.length+' submission'+(entries.length===1?'':'s')+' for this plan';
 $('entryRows').innerHTML=entries.map(e=>'<tr><td><b>'+esc(e.invoice_no)+'</b></td><td>'+esc(e.item_name)+'</td><td class="money">'+esc(new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR'}).format(Number(e.amount)))+'</td><td><b>'+esc(e.sales_person_name.toUpperCase())+'</b>'+'</td><td>'+esc(e.upi_mobile)+'</td><td>'+esc(new Date(e.submitted_at).toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'}))+'</td>'+(canManage&&managementView?'<td><button type="button" class="secondary entry-edit" data-edit-entry="'+e.id+'">Edit</button></td>':'')+'</tr>').join('')||'<tr><td colspan="7" class="empty">No submissions for this plan yet.</td></tr>';
}
function creationLabel(plan){
 if(!plan.created_at)return '';
 const value=plan.created_at,date=new Date(/[zZ]$|[+-]\d{2}:\d{2}$/.test(value)?value:value+'+05:30');
 return Number.isNaN(date.getTime())?'':date.toLocaleString('en-IN',{timeZone:'Asia/Kolkata',day:'2-digit',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit'});
}
async function showOffer(plan,current){
 $('offerSummary').hidden=!managementView||!plan;
 if(offerMediaURL){URL.revokeObjectURL(offerMediaURL);offerMediaURL='';}$('offerMedia').replaceChildren();
 if(!managementView||!plan)return;
 $('offerTitle').textContent=plan.name;$('offerDescription').textContent=plan.description||'';
 $('offerReference').textContent='Offer #'+plan.id+(creationLabel(plan)?' ? '+creationLabel(plan):'');
 if(!plan.offer_media_type)return;
 $('offerMedia').textContent='Loading saved offer?';
 try{
  const response=await fetch(base+'/api/incentive-forms/plans/'+plan.id+'/media',{headers:{Authorization:'Bearer '+token},cache:'no-store'});if(!response.ok)throw Error('Unavailable');
  const blob=await response.blob();if(current!==version)return;offerMediaURL=URL.createObjectURL(blob);
  const media=document.createElement(plan.offer_media_type.startsWith('video/')?'video':'img');media.src=offerMediaURL;media.alt=plan.name;if(plan.offer_media_type.startsWith('video/')){media.controls=true;media.playsInline=true;media.preload='metadata';}
  $('offerMedia').replaceChildren(media);
 }catch{if(current===version)$('offerMedia').textContent='Saved media is unavailable for this offer.';}
}
async function showPlan(){
 const current=++version,plan=selected();requestKey=null;editingEntry=null;entryCache=[];$('cancelEntry').hidden=true;$('submitEntry').textContent='Submit incentive form';$('entryForm').reset();$('planEditor').hidden=true;void showOffer(plan,current);
 $('entryPanel').hidden=!plan||managementView;$('entriesPanel').hidden=!plan||(managementView&&!canReview);$('entryActionsHeading').hidden=!canManage||!managementView;$('editPlan').hidden=!canManage||!plan||!managementView;
 if(!plan){$('entryRows').innerHTML='';return;}
 const url=new URL(location.href);url.searchParams.set('plan',plan.id);history.replaceState(null,'',url.pathname+url.search);
 $('planTitle').textContent=plan.name;$('planDescription').textContent=plan.description;
 $('planBadge').hidden=plan.active;$('planBadge').textContent=plan.active?'':'Form closed';$('planBadge').classList.toggle('closed',!plan.active);
 $('planPeriod').textContent=plan.start_date||plan.end_date?'Invoice period: '+(plan.start_date||'Any start date')+' to '+(plan.end_date||'No end date'):'';
 $('invoiceDate').min=plan.start_date||'';$('invoiceDate').max=plan.end_date&&plan.end_date<today?plan.end_date:today;
 $('entryForm').elements.sales_person_name.value=userName;
 $('entriesTitle').textContent=managementView?'Plan submissions ? '+plan.name+' (#'+plan.id+')':'My submission history';$('exportEntries').hidden=!canReview||!managementView;
 $('entryRows').innerHTML='<tr><td colspan="6" class="empty">Loading submissions…</td></tr>';$('entryCount').textContent='';
 setBusy(busy);
 try{const data=await api('/plans/'+plan.id+(managementView?'/entries':'/my-entries'));if(current===version)reviewRows(data.entries);}catch(error){if(current===version){$('entryRows').innerHTML='<tr><td colspan="6" class="empty">Unable to load submissions. Use Refresh to retry.</td></tr>';message(error.message,true);}}
}
async function load(preferred){
 const data=await api('/plans');plans=data.plans;canManage=data.can_manage;canReview=data.can_review;today=data.today;userName=data.name;
 $('newPlan').hidden=!canManage||!managementView;
 $('pageHeader').hidden=!managementView||!canReview;$('planSelector').hidden=!managementView&&!!parameters.get('plan');
 if(managementView&&!canReview){$('planSelector').hidden=true;$('entryPanel').hidden=true;$('entriesPanel').hidden=true;message('You do not have permission to review incentive submissions.',true);return;}
 $('planSelect').innerHTML=plans.map(p=>'<option value="'+p.id+'">'+esc(p.name)+' ? #'+p.id+(creationLabel(p)?' ? '+esc(creationLabel(p)):'')+(p.active?'':' (Closed)')+'</option>').join('')||'<option value="">No incentive plans available</option>';
 const wanted=Number(preferred||new URL(location.href).searchParams.get('plan'));
 if(wanted&&!plans.some(p=>p.id===wanted)){
  $('planSelect').innerHTML='<option value="">Choose another incentive plan</option>'+$('planSelect').innerHTML;$('planSelect').value='';message('This incentive plan is not available. Choose a plan from the list.',true);
 }else $('planSelect').value=String(wanted||plans[0]?.id||'');
 if(!plans.length)message(canManage?'Create an incentive plan to start collecting submissions.':'No incentive forms are available yet.');
 await showPlan();setBusy(false);
}
$('planSelect').onchange=()=>{if(busy)return;message('');void showPlan();};
$('refresh').onclick=async()=>{if(busy)return;setBusy(true);try{await load($('planSelect').value);}catch(error){message(error.message,true);}finally{setBusy(false);}};
function openPlanEditor(plan){
 if(!canManage||!managementView||busy)return;
 editing=plan?.id||null;const form=$('planForm');form.reset();$('planEditorTitle').textContent=plan?'Edit incentive plan':'New incentive plan';
 form.elements.name.value=plan?.name||'';form.elements.description.value=plan?.description||'';form.elements.start_date.value=plan?.start_date||'';form.elements.end_date.value=plan?.end_date||'';form.elements.active.checked=plan?plan.active:true;
 $('planEditor').hidden=false;form.elements.name.focus();
}
$('newPlan').onclick=()=>openPlanEditor(null);$('editPlan').onclick=()=>openPlanEditor(selected());$('cancelPlan').onclick=()=>{$('planEditor').hidden=true;};
$('planForm').onsubmit=async event=>{
 event.preventDefault();if(busy||!canManage||!managementView)return;const form=new FormData(event.currentTarget),body={name:form.get('name').trim(),description:form.get('description').trim(),start_date:form.get('start_date')||null,end_date:form.get('end_date')||null,active:form.has('active')};
 if(body.start_date&&body.end_date&&body.start_date>body.end_date){message('End date must be on or after start date.',true);return;}
 setBusy(true);try{const plan=await api('/plans'+(editing?'/'+editing:''),{method:editing?'PUT':'POST',body:JSON.stringify(body)});await load(plan.id);message('Incentive plan saved.');}catch(error){message(error.message,true);}finally{setBusy(false);}
};
$('entryForm').onsubmit=async event=>{
 event.preventDefault();if(busy)return;const plan=selected();if(!plan?.active&&!editingEntry){message('This incentive form is closed.',true);return;}
 const form=new FormData(event.currentTarget),body={invoice_no:form.get('invoice_no').trim(),invoice_date:form.get('invoice_date'),item_name:form.get('item_name').trim(),amount:form.get('amount'),sales_person_name:form.get('sales_person_name').trim(),upi_mobile:form.get('upi_mobile').trim()};
 if(!body.invoice_no||!body.item_name||!body.sales_person_name||!/^\d{10}$/.test(body.upi_mobile)||!/^\d+(\.\d{1,2})?$/.test(body.amount)||Number(body.amount)<=0){message('Fill all fields, enter a positive amount and a 10-digit UPI mobile number.',true);return;}
 const signature=JSON.stringify([plan.id,body]);if(requestKey?.signature!==signature)requestKey={signature,id:crypto.randomUUID()};if(!editingEntry)body.request_id=requestKey.id;
 setBusy(true);try{const wasEditing=!!editingEntry;const entry=await api('/plans/'+plan.id+'/entries'+(editingEntry?'/'+editingEntry:''),{method:editingEntry?'PATCH':'POST',body:JSON.stringify(body)});await showPlan();message(wasEditing?'Submission updated successfully.':'Submitted successfully. Your reference is #'+entry.id+'.');}catch(error){message(error.message,true);}finally{setBusy(false);}
};
$('entryRows').onclick=event=>{
 if(!canManage||busy)return;const button=event.target.closest('[data-edit-entry]');if(!button)return;
 const entry=entryCache.find(e=>e.id===Number(button.dataset.editEntry));if(!entry)return;
 editingEntry=entry.id;$('entryPanel').hidden=false;const form=$('entryForm');for(const key of ['invoice_no','invoice_date','item_name','amount','sales_person_name','upi_mobile'])form.elements[key].value=entry[key];
 $('cancelEntry').hidden=false;$('submitEntry').textContent='Save changes';setBusy(false);form.elements.invoice_no.focus();message('Editing submission #'+entry.id+'.');
};
$('cancelEntry').onclick=()=>{if(!busy){void showPlan();message('');}};
$('exportEntries').onclick=async()=>{
 const plan=selected();if(!plan||busy||!canReview||!managementView)return;setBusy(true);
 try{const response=await fetch(base+'/api/incentive-forms/plans/'+plan.id+'/export',{headers:{Authorization:'Bearer '+token},cache:'no-store'});if(!response.ok)throw Error('Unable to download submissions.');const blob=await response.blob(),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='incentive-plan-'+plan.id+'.csv';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(error){message(error.message,true);}finally{setBusy(false);}
};
setBusy(true);load().catch(error=>{message(error.message,true);setBusy(false);});
})();
