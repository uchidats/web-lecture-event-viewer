const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const ctx=vm.createContext({console,document:{getElementById:()=>null,addEventListener(){}},setTimeout,clearTimeout,URLSearchParams,AbortController});
for(const file of ['venues.js','companies.js','events.js','script.js'])vm.runInContext(fs.readFileSync(file,'utf8'),ctx);
ctx.fixture=JSON.parse(vm.runInContext('JSON.stringify(sampleEvents.find(e=>e.isConference))',ctx));
ctx.fixture.calendarStatus={google:{status:'busy',conflicts:[{title:'Dummy Google',start:'18:00',end:'19:00'}]},icloud:{status:'busy',conflicts:[{title:'当直引継ぎミーティング',start:'18:00',end:'19:00'}]}};
const original=JSON.stringify(ctx.fixture);
function evaluate(code){return vm.runInContext(code,ctx);}
for(const provider of ['google','both','icloud','none']){
  evaluate(`state.calendarSettings.calendarProvider="${provider}"`);
  for(const [liveState,connected,badge] of [[null,false,''],['disconnected',false,''],['error',false,''],['loading',true,'カレンダー確認中…'],['error',true,'予定を取得できません'],['unknown',true,'開催日時・タイムゾーン要確認'],['ready',true,'🟢 空きあり']]){
    if(liveState===null)delete ctx.GoogleCalendar;
    else ctx.GoogleCalendar={connected:()=>connected,snapshot:()=>({state:liveState,status:'free',registered:false,conflicts:[]})};
    const status=evaluate('computeEffectiveScheduleStatus(fixture)');
    assert.equal(status.statusKey,liveState==='ready'&&['google','both'].includes(provider)?'free':'unlinked');assert.equal(status.conflicts.length,0);
    const html=evaluate('createEventCardHtml(fixture)');assert.ok(!html.includes('当直引継ぎミーティング'));assert.ok(!html.includes('Dummy Google'));assert.ok(!html.includes('conflict-provider-tag'));
    // 未接続・要再接続・未連携は全カードで同じなので、カードには何も出さない
    const expected=['google','both'].includes(provider)?badge:'';
    assert.equal(status.badgeText,expected);assert.equal(html.includes('class="schedule-badge '),!!expected,provider+' '+liveState);assert.ok(!/未接続|未連携|再接続/.test(html));
  }
}
// 接続の状態はヘッダーの1か所だけに表示する
for(const [provider,phase,text] of [['both','disconnected','Google 未接続'],['google','disconnected','Google 未接続'],['both','expired','Google 要再接続'],['google','error','Google 要再接続'],
  ['both','connecting','Google + iCloud'],['both','connected','Google + iCloud'],['google','connected','Google連携'],['icloud','disconnected','iCloud連携'],['none','expired','未連携']]){
  ctx.GoogleCalendar={connectionState:()=>phase};evaluate(`state.calendarSettings.calendarProvider="${provider}";elements.calendarSettingsIndicator={style:{}};updateSettingsIndicator()`);
  assert.equal(evaluate('elements.calendarSettingsIndicator.innerHTML??elements.calendarSettingsIndicator.textContent').replace(/<[^>]+>/g,'').replace('&nbsp;',' '),text);
}
evaluate('elements.calendarSettingsIndicator=null');
for(const [status,key]of [['partial','partial_conflict'],['busy','conflict']]){
  ctx.GoogleCalendar={snapshot:()=>({state:'ready',status,registered:false,conflicts:[{providerLabel:'Google',title:'Live Google meeting',start:'18:00',end:'19:00'}]})};
  evaluate('state.calendarSettings.calendarProvider="both"');assert.equal(evaluate('computeEffectiveScheduleStatus(fixture).statusKey'),key);
  const html=evaluate('createEventCardHtml(fixture)');assert.ok(html.includes('Live Google meeting'));assert.ok(!html.includes('当直引継ぎミーティング'));
}
assert.equal(JSON.stringify(ctx.fixture),original,'sample settings/data are preserved');
assert.equal(evaluate('typeof computeLegacyCalendarMockStatus'),'function');
ctx.GoogleCalendar={snapshot:()=>({state:'ready',status:'free',registered:false,conflicts:[]})};
evaluate('state.events=[fixture]; state.filters.scheduleStatus=new Set(["conflict"]); state.filters.year.clear();');
assert.equal(evaluate('getFilteredEvents().length'),0,'iCloud-only dummy busy must not match the conflict filter');
evaluate('state.filters.scheduleStatus.clear();state.filters.keyword="当直引継ぎミーティング"');
assert.equal(evaluate('getFilteredEvents().length'),0,'hidden mock appointments must not participate in keyword search');
console.log('PASS: no mock conflicts in cards for all providers and all Google connection states; live Google conflicts and legacy data/helpers preserved.');
