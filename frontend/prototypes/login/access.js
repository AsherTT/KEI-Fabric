'use strict';
const params = new URLSearchParams(location.search);
const $ = selector => document.querySelector(selector);
const all = selector => Array.from(document.querySelectorAll(selector));
$('.top').prepend($('.brand'));
const copy = {
  "zh": {
    "back": "返回首页",
    "title": "登录评测工作台",
    "newTitle": "创建工作台账号",
    "name": "姓名",
    "nameHint": "请输入姓名",
    "account": "工作邮箱或本地账号",
    "accountHint": "请输入邮箱或账号",
    "email": "工作邮箱",
    "password": "密码",
    "set": "设置密码",
    "prompt": "请输入密码",
    "show": "显示密码",
    "hide": "隐藏密码",
    "guide": "至少 10 位，大写字母、数字和符号任选两类。",
    "enter": "登录",
    "create": "创建账号",
    "example": "免登录查看财报问答示例",
    "noAccount": "还没有账号？",
    "existing": "已有账号？",
    "join": "注册账号",
    "return": "返回登录",
    "badName": "姓名应为 2 至 80 个字。",
    "missing": "请输入工作邮箱或本地账号。",
    "badMail": "请填写完整的工作邮箱。",
    "empty": "请输入密码。",
    "weak": "请补全下方密码要求。",
    "retry": "重新提交",
    "preview": "原型演示，请用示例密码",
    "length": "至少 10 位",
    "upper": "大写",
    "digit": "数字",
    "symbol": "符号",
    "short": "还差 {n} 位",
    "more": "还需 {n} 类字符",
    "ready": "已符合密码要求",
    "waiting": "正在检查…",
    "created": "注册演示完成",
    "entered": "登录演示完成",
    "again": "重新体验登录",
    "success": "仅在本页检查了示例信息，未创建账号，也未登录真实工作台。",
    "sample": "查看财报问答示例",
    "failed": "演示连接中断，已保留输入。请重试。"
  },
  "en": {
    "back": "Home",
    "title": "Sign in to KEI Fabric",
    "newTitle": "Create your account",
    "name": "Name",
    "nameHint": "Your name",
    "account": "Work email or local username",
    "accountHint": "Email or username",
    "email": "Work email",
    "password": "Password",
    "set": "Create a password",
    "prompt": "Enter your password",
    "show": "Show password",
    "hide": "Hide password",
    "guide": "Use 10+ characters and two of the other three options.",
    "enter": "Sign in",
    "create": "Create account",
    "example": "Explore sample financial Q&A",
    "noAccount": "New to KEI Fabric?",
    "existing": "Have an account?",
    "join": "Sign up",
    "return": "Sign in",
    "badName": "Enter a name between 2 and 80 characters.",
    "missing": "Enter your email or local username.",
    "badMail": "Enter a valid work email.",
    "empty": "Enter your password.",
    "weak": "Check the password requirements below.",
    "retry": "Try again",
    "preview": "Use a sample password",
    "length": "10+ characters",
    "upper": "Uppercase",
    "digit": "Number",
    "symbol": "Symbol",
    "short": "Characters needed: {n}",
    "more": "Types needed: {n}",
    "ready": "Password requirements met",
    "waiting": "Checking…",
    "created": "Sign-up demo complete",
    "entered": "Sign-in demo complete",
    "again": "Try sign-in again",
    "success": "Details were checked locally. No account was created and no session started.",
    "sample": "View sample financial Q&A",
    "failed": "Simulated connection lost. Your entries are still here. Try again."
  }
};
let lang=params.get('lang')==='en'?'en':'zh';
let register=params.get('mode')==='register';
let failOnce=params.get('state')==='offline';
let phase='idle';
const nameField=$('#name'),account=$('#account'),password=$('#password'),form=$('form');
const touched=new Set();
const reduce=matchMedia('(prefers-reduced-motion: reduce)');
const atom="[A-Za-z0-9!#$%&'*+/=?^_"+String.fromCharCode(96)+"{|}~-]+";
const dns='[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
const email=new RegExp('^'+atom+'(?:\\.'+atom+')*@(?:'+dns+'\\.)+'+dns+'$');
function rules(){
  const p=password.value;
  return [Array.from(p).length>=10,/[A-Z]/.test(p),/[0-9]/.test(p),/[^A-Za-z0-9]/.test(p)];
}
function error(el){
  const v=el.value.trim();
  if(el===nameField)return register && (Array.from(v).length<2 || Array.from(v).length>80 || v.includes('\0'))?'badName':'';
  if(el===account)return register ? (v.length<=190 && v.split('@')[0].length<=64 && email.test(v)?'':'badMail') : (v?'':'missing');
  if(!password.value)return 'empty';
  const checks=rules();
  return register && (!checks[0] || checks.filter(Boolean).length<3)?'weak':'';
}
function feedback(){
  const c=copy[lang];
  for(const input of all('input')){
    const key=touched.has(input)?error(input):'';
    const field=input.closest('.field');
    input.setAttribute('aria-invalid',String(!!key));
    field.toggleAttribute('data-invalid',!!key);
    field.toggleAttribute('data-valid',register && input.value!=='' && !error(input));
    const message=$('#'+input.id+'-error');
    if(message.textContent!==(c[key]||''))message.textContent=c[key]||'';
  }
  const checks=rules(), types=checks.slice(1).filter(Boolean).length;
  all('.meter i').forEach((el,i)=>el.classList.toggle('met',checks[i]));
  all('.rules span').forEach((el,i)=>el.classList.toggle('met',checks[i]));
  const left=[];
  if(!checks[0])left.push(c.short.replace('{n}',10-Array.from(password.value).length));
  if(types<2)left.push(c.more.replace('{n}',2-types));
  $('#guide').toggleAttribute('data-ready',!left.length);
  const hint=!password.value?c.guide:left.length?left.join(' · '):c.ready;
  if($('#hint').textContent!==hint)$('#hint').textContent=hint;
  const shown=password.type==='text';
  $('#eye').setAttribute('aria-label',shown?c.hide:c.show);
  $('#eye').setAttribute('aria-pressed',String(shown));
  $('#eye use').setAttribute('href',shown?'#hidden':'#visible');
}
function render(){
  const c=copy[lang],busy=phase==='busy',done=phase==='done',failed=phase==='failed';
  document.documentElement.lang=lang==='zh'?'zh-CN':'en';
  document.body.dataset.mode=register?'register':'login';
  document.body.dataset.state=phase;
  all('[data-t]').forEach(el=>el.textContent=c[el.dataset.t]);
  all('[data-lang]').forEach(el=>el.setAttribute('aria-pressed',String(el.dataset.lang===lang)));
  $('#heading').textContent=done?(register?c.created:c.entered):register?c.newTitle:c.title;
  document.title=$('#heading').textContent+' · KEI Fabric';
  form.hidden=done;
  $('#done').hidden=!done;
  $('#done p').textContent=done?c.success:'';
  nameField.closest('.field').hidden=nameField.disabled=$('#guide').hidden=!register;
  nameField.placeholder=c.nameHint;
  $('label[for=account]').textContent=register?c.email:c.account;
  const label=$('label[for=password]');
  label.textContent=register?c.set:c.password;
  const tip=document.createElement('span');
  tip.className='preview-tip';tip.textContent=c.preview;label.append(tip);
  if(account.type!==(register?'email':'text')) account.type=register?'email':'text';
  account.placeholder=register?'name@example.com':c.accountHint;
  password.placeholder=c.prompt;
  all('input').forEach(el=>el.readOnly=busy);
  form.setAttribute('aria-busy',String(busy));
  $('#eye').disabled=$('#submit').disabled=$('.alternate button').disabled=busy;
  $('#notice').hidden=!failed;
  $('#notice').textContent=failed?c.failed:'';
  $('#submit span').textContent=busy?c.waiting:failed?c.retry:register?c.create:c.enter;
  $('.alternate span').textContent=done?'':register?c.existing:c.noAccount;
  $('.alternate button').textContent=done?(register?c.return:c.again):register?c.return:c.join;
  const home='../homepage/index.html?lang='+lang;
  all('[data-home]').forEach(el=>el.href=home);
  $('.sample').href=home+'#use-cases';
  if(done)$('.sample span').textContent=c.sample;
  feedback();
}
function refresh(animate=false){
  const targets=all('.top,.field,#submit,.alternate,.sample');
  const start=targets.map(el=>el.getBoundingClientRect());
  render();
  if(!animate||reduce.matches)return;
  targets.forEach((el,i)=>{
    const end=el.getBoundingClientRect();
    if(!end.height)return;
    const dy=start[i].height?start[i].top-end.top:-12;
    el.animate([{transform:'translateY('+dy+'px)',opacity:start[i].height ? .8 : 0},{transform:'none',opacity:1}],{duration:280,easing:'cubic-bezier(.22,1,.36,1)'});
  });
}
function syncUrl(){
  const url=new URL(location.href);
  url.searchParams.set('lang',lang);
  url.searchParams.set('mode',register?'register':'login');
  if(!failOnce)url.searchParams.delete('state');
  if(location.protocol==='file:')return;
  history.replaceState(null,'',url);
}
all('[data-lang]').forEach(btn=>{
  btn.onmousedown=e=>{if(document.activeElement.matches('input'))e.preventDefault()};
  btn.onclick=()=>{lang=btn.dataset.lang;render();syncUrl()};
});
let localAccount='',workMail='';
$('.alternate button').onclick=()=>{
  if(phase==='busy')return;
  if(register || email.test(account.value.trim())) workMail=account.value.trim();
  else {localAccount=account.value;workMail=''}
  register=phase==='done'?false:!register;
  account.value=register?workMail:workMail||localAccount;
  password.value='';password.type='password';
  touched.clear();phase='idle';refresh(true);syncUrl();
  const first=register?nameField:account.value?password:account;
  if(matchMedia('(pointer:fine)').matches)first.focus({preventScroll:true});
  else $('#heading').focus({preventScroll:true});
  if($('#heading').getBoundingClientRect().top<0)window.scrollTo(0,0);
};
$('#eye').onmousedown=e=>e.preventDefault();
$('#eye').onclick=()=>{
  const start=password.selectionStart,end=password.selectionEnd;
  password.type=password.type==='password'?'text':'password';
  feedback();password.focus({preventScroll:true});password.setSelectionRange(start,end);
};
form.oninput=e=>{
  if(phase==='failed'){phase='idle';render()}
  if(!e.isComposing)feedback();
};
form.addEventListener('keydown',e=>{
  if(e.key==='Tab' && e.target.matches('input') && e.target.value && e.target!==password){
    touched.add(e.target);feedback();
  }
});
form.onsubmit=async e=>{
  e.preventDefault();
  if(phase==='busy'||phase==='done')return;
  all('input:enabled').forEach(el=>touched.add(el));
  feedback();
  const invalid=$('input[aria-invalid=true]');
  if(invalid){
    invalid.focus();
    if(!reduce.matches)invalid.parentElement.animate([0,-5,4,-2,0].map(x=>({transform:'translateX('+x+'px)'})),{duration:270});
    return;
  }
  password.type='password';phase='busy';render();
  await new Promise(resolve=>setTimeout(resolve,800));
  if(failOnce){
    failOnce=false;phase='failed';render();syncUrl();$('#submit').focus();return;
  }
  password.value='';touched.clear();phase='done';render();$('#heading').focus();
};
render();
