const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {JSDOM}=require('jsdom');
const tick=()=>new Promise(r=>setImmediate(r));
const flush=async()=>{for(let i=0;i<12;i++)await tick();};
for (const [language,expected] of [['pl',['Przycisk','Kafelek','Kompaktowa','Pełna']],['en',['Button','Tile','Compact','Full']]]) {
  test(`dashboard variant choices are named in the user's language (${language})`,async()=>{
    const dom=new JSDOM('',{runScripts:'dangerously',pretendToBeVisual:true,url:'http://localhost/'}),w=dom.window;
    w.eval(readFileSync('ha-device-health.js','utf8'));
    const card=w.document.createElement('ha-device-health');
    try{
      card.setConfig({variant:'full'});w.document.body.append(card);
      card.hass={language,locale:{language},user:{id:'admin',is_admin:true},connection:{connected:true},states:{},panels:{lovelace:{config:{mode:'storage'}}},callWS:async()=>[]};
      await flush();
      const select=card.shadowRoot.querySelector('[data-device-dashboard-footer] select');
      assert.ok(select,'footer select rendered');
      assert.deepEqual([...select.options].map(o=>o.textContent),expected);
      assert.deepEqual([...select.options].map(o=>o.value),['button','tile','compact','full'], '5.4.3: the same four sizes as the card editor');
    }finally{card.remove();w.close();}
  });
}
