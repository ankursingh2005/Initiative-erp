const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

test('welcome decoration cannot intercept Ads button clicks', () => {
  const home = fs.readFileSync('static/home.html', 'utf8');
  const decoration = home.match(/\.content-head::before\s*\{([^}]+)\}/)[1];
  assert.match(decoration, /pointer-events:\s*none/);
  assert.match(home, /\.content-head > \.ads-button\s*\{[^}]*position:\s*relative;[^}]*z-index:\s*1/);
});

for (const role of ['Admin', 'HR', 'CEO', 'Director', 'AccountsManager', 'SalesExecutive', 'Owner', 'BrandPartner']) {
test(`${role}: Ads editor is available only to Admin and HR`, async () => {
  const nodes = [];
  function element(tag) {
    const fields = new Map();
    const node = { tagName: tag?.toUpperCase(), files: [], value: '', children: [],
      setAttribute() {}, append(...items) { this.children.push(...items); }, before() {},
      replaceChildren() { this.children = []; }, addEventListener() {},
      showModal() { this.open = true; }, close() { this.open = false; },
      querySelector(selector) { if (!fields.has(selector)) fields.set(selector, element('input')); return fields.get(selector); },
      querySelectorAll() { return []; } };
    nodes.push(node); return node;
  }
  const head = element('div'), stage = element('div');
  vm.runInNewContext(fs.readFileSync('static/home-ads.js', 'utf8'), {
    location: { pathname: '/erp/home' },
    localStorage: { getItem: key => key === 'role' ? role : 'token' },
    document: { body: element('body'), createElement: element,
      querySelector: selector => selector === '.content-head' ? head : stage },
    fetch: async () => { throw new Error('Server unavailable'); },
    console: { error() {} }, setInterval() {}, requestAnimationFrame() {}, URL,
  });
  const button = head.children.find(node=>node.className==='ads-button');
  const editor = nodes.find(node => node.tagName === 'DIALOG');
  if (['CEO','Director','AccountsManager'].includes(role)){assert.ok(editor);button.onclick();assert.equal(editor.open,true);assert.match(editor.querySelector('.ads-plan-workspace').src,/view=manage/);assert.doesNotMatch(editor.innerHTML,/adTitle|Advertisement settings/);return;}
  if (!['Admin', 'HR'].includes(role)) {
    assert.equal(editor, undefined);
    assert.equal(button, undefined);
    return;
  }
  assert.match(editor.innerHTML, /id="adsTitle">ADS<\/h2>/);assert.doesNotMatch(editor.innerHTML,/adIncentivePlan|No form selected/);assert.match(editor.innerHTML,/created automatically/);
  assert.match(editor.innerHTML, /Close advertisement editor">&times;/);
  assert.ok(!editor.innerHTML.includes('Create your banner once'));
  const pending = button.onclick();
  assert.equal(editor.open, true);
  await pending;
  assert.equal(editor.querySelector('.ads-status').textContent, 'Server unavailable');
  editor.getBoundingClientRect = () => ({left: 100, right: 600, top: 100, bottom: 700});
  editor.onclick({target: editor, clientX: 200, clientY: 200});
  assert.equal(editor.open, true, 'clicking popup padding keeps it open');
  editor.onclick({target: editor.querySelector('form'), clientX: 200, clientY: 200});
  assert.equal(editor.open, true, 'clicking form keeps it open');
  editor.onclick({target: editor, clientX: 50, clientY: 200});
  assert.equal(editor.open, false, 'clicking outside closes the popup');
  editor.showModal();
  editor.querySelector('[data-close]').onclick();
  assert.equal(editor.open, false);
});
}


for(const planID of [4,5,'javascript:alert(1)','https://example.test/form']){
 test('home banner links only to a valid internal incentive plan: '+planID,async()=>{
  const nodes=[];function element(tag){const node={tagName:tag.toUpperCase(),children:[],setAttribute(){},before(){},append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},style:{setProperty(){}}};nodes.push(node);return node;}
  const stage=element('div');vm.runInNewContext(fs.readFileSync('static/home-ads.js','utf8'),{location:{pathname:'/erp/home'},localStorage:{getItem:key=>key==='role'?'SalesExecutive':'token'},document:{createElement:element,querySelector:()=>stage},fetch:async()=>({ok:true,json:async()=>({visible:true,version:'1',incentive_plan_id:planID})}),URL,setInterval(){},requestAnimationFrame(){},console});
  await new Promise(resolve=>setImmediate(resolve));const link=nodes.find(n=>n.tagName==='A');
  if(typeof planID==='number'){assert.equal(link.className,'home-ad-form-link');assert.equal(link.textContent,'Click & fill this form for incentive');assert.equal(link.href,'/erp/incentive-forms?view=fill&plan='+planID);assert.ok(nodes.find(n=>n.className==='home-ad-form-actions').children.includes(link));}else assert.equal(link.href,'/erp/incentive-forms?view=fill');
 });
}

test('submission count badge refreshes when entries change without an advertisement edit',async()=>{
 const nodes=[];let poll,count=1;function element(tag){const fields=new Map();const node={tagName:tag.toUpperCase(),children:[],addEventListener(){},setAttribute(){},before(){},append(...items){this.children.push(...items);},replaceChildren(){this.children=[];},style:{setProperty(){}},querySelector(selector){if(!fields.has(selector))fields.set(selector,element('input'));return fields.get(selector);},querySelectorAll(){return [];}};nodes.push(node);return node;}
 const stage=element('div');vm.runInNewContext(fs.readFileSync('static/home-ads.js','utf8'),{location:{pathname:'/home'},localStorage:{getItem:key=>key==='role'?'Admin':'token'},document:{body:element('body'),createElement:element,hidden:false,querySelector:selector=>selector==='.ads-editor[open]'?null:stage},fetch:async()=>({ok:true,json:async()=>({title:'Offer',visible:true,version:'unchanged',incentive_plan_id:1,submission_count:count})}),URL,setInterval(fn){poll=fn;},requestAnimationFrame(){},console});
 await new Promise(resolve=>setImmediate(resolve));const badge=nodes.find(n=>n.className==='home-ad-submission-count');assert.equal(badge.textContent,'1');assert.equal(badge.hidden,false);
 count=3;poll();await new Promise(resolve=>setImmediate(resolve));assert.equal(badge.textContent,'3');
 count=null;poll();await new Promise(resolve=>setImmediate(resolve));assert.equal(badge.hidden,true);assert.equal(badge.textContent,'');
});
