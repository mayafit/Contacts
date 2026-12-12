/**
 * @fileoverview The Home tab styles: the approved mockup CSS (home-ai-first-mockup.html),
 * scoped under .home-root, with its font sizes following the Owner text settings (AD-41
 * rule 5). Light and dark are two variable sets on [data-theme]; direction comes from
 * [dir] on the root, so logical properties flip for Hebrew.
 * @module Contacts/home/homeStyles
 */

/** Wrapped in .home-root; nested rules are resolved by the CSS-in-JS engine */
export const HOME_CSS = `.home-root{
&{
  --bg:#f3f4f7;--bg2:#e9ecf3;--card:#fff;--card2:#f8f9fb;--panel:rgba(255,255,255,.6);--line:#e2e5ec;
  --text:#14181f;--muted:#586172;--btn:#14181f;--btn-ink:#fff;--glass:rgba(255,255,255,.74);
  --heat:#c2410c;--heat-t:#fff0e4;--blue:#1d4ed8;--blue-t:#e8efff;--green:#15803d;--green-t:#e5f6ea;
  --amber:#f59e0b;--amber-ink:#1a1203;--amber-text:#8a4a00;--amber-t:#fff5dc;--warn:#b42318;--warn-t:#fdeceb;
  --mute:#586172;--mute-t:#eef0f4;--ink-on:#fff;--shadow:0 1px 2px rgba(20,24,31,.05),0 8px 24px rgba(20,24,31,.07);
  --dir:1;--ease:cubic-bezier(.2,.8,.2,1);
}
&[data-theme=dark]{
  --bg:#0c1016;--bg2:#10151d;--card:#161c25;--card2:#1b222d;--panel:rgba(22,28,37,.6);--line:#263040;
  --text:#e9edf3;--muted:#9ba6b6;--btn:#e9edf3;--btn-ink:#10151d;--glass:rgba(22,28,37,.72);
  --heat:#fb923c;--heat-t:#2e1c10;--blue:#82aaff;--blue-t:#16233f;--green:#4ade80;--green-t:#10281b;
  --amber:#fbbf24;--amber-ink:#1a1203;--amber-text:#fbbf24;--amber-t:#2b2209;--warn:#ff8a80;--warn-t:#33181a;
  --mute:#9ba6b6;--mute-t:#222a36;--ink-on:#111;--shadow:0 1px 2px rgba(0,0,0,.4),0 10px 30px rgba(0,0,0,.35);
}
&[dir=rtl]{--dir:-1}
*{box-sizing:border-box}

&{margin:0;font-family:"Segoe UI","Rubik",system-ui,-apple-system,"Noto Sans Hebrew","Arial Hebrew",sans-serif;color:var(--text);
  background:radial-gradient(1200px 500px at 80% -10%,var(--bg2),transparent),var(--bg);min-height:100vh;
  padding-bottom:calc(var(--askh,150px) + 28px);line-height:1.4;transition:background .25s,color .25s}
button{font:inherit;color:inherit;cursor:pointer;-webkit-tap-highlight-color:transparent}
button:focus-visible,input:focus-visible,summary:focus-visible,a:focus-visible{outline:3px solid var(--blue);outline-offset:2px}
.i{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
.i.sm{width:16px;height:16px}.i.fill{fill:currentColor;stroke:none}
&[dir=rtl] .flip{transform:scaleX(-1)}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
.wrap{max-width:1180px;margin:0 auto;padding:0 16px}
/* header */
.top{display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;padding:18px 0 10px}
.brand{display:flex;align-items:center;gap:12px}
.orb{width:40px;height:40px;border-radius:14px;background:linear-gradient(135deg,#f59e0b,#ea580c);display:grid;place-items:center;color:#fff;box-shadow:0 6px 16px rgba(234,88,12,.35)}
h1{font-size:calc(24px * var(--ui-heading,1));margin:0;letter-spacing:-.01em;line-height:1.1}
.date{font-size:calc(13px * var(--ui-small,1));color:var(--muted)}
.tools{display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
.ibtn{min-width:44px;height:44px;border-radius:14px;border:1px solid var(--line);background:var(--card);display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:0 12px;font-weight:600;font-size:calc(14px * var(--ui-body,1));transition:transform .15s,background .2s}
.ibtn:active{transform:scale(.94)}
/* ask */
.ask{position:fixed;inset-inline:0;bottom:0;z-index:40;padding:0 10px calc(10px + env(safe-area-inset-bottom))}
.ask-inner{position:relative;max-width:780px;margin:0 auto;display:flex;flex-direction:column;gap:8px;background:var(--glass);
  -webkit-backdrop-filter:blur(20px) saturate(1.5);backdrop-filter:blur(20px) saturate(1.5);border:1px solid var(--line);border-radius:28px;padding:10px;box-shadow:var(--shadow)}
.ask-panel{order:1;max-height:min(52vh,420px);overflow:auto;display:none;flex-direction:column;gap:10px;padding:6px 4px}
.ask-panel.open{display:flex}
.ask-form{order:2;display:flex;align-items:center;gap:8px;background:var(--card);border:1px solid var(--line);border-radius:22px;padding:4px 4px 4px 14px;padding-inline:14px 4px;transition:border-color .2s,box-shadow .2s}
.ask-form:focus-within{border-color:var(--amber);box-shadow:0 0 0 3px rgba(245,158,11,.25)}
.ask-form .i.spark{color:var(--amber-text)}
.ask-form input{flex:1;min-width:0;border:0;background:none;font:inherit;font-size:calc(16px * var(--ui-body,1));color:var(--text);height:44px;outline:0}
.ask-form input::placeholder{color:var(--muted)}
.round{width:44px;height:44px;border-radius:50%;border:0;display:grid;place-items:center;background:var(--mute-t);color:var(--text);flex:none;transition:transform .15s,background .2s}
.round:active{transform:scale(.92)}
.round.send{background:var(--amber);color:var(--amber-ink)}
.round.mic.on{background:var(--warn);color:#fff;animation:pulse 1.1s infinite}
.chips{order:3;display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding-bottom:2px}
.chips::-webkit-scrollbar{display:none}
.chip{white-space:nowrap;border:1px solid var(--line);background:var(--card);border-radius:999px;min-height:40px;padding:0 14px;font-size:calc(14px * var(--ui-body,1));display:inline-flex;align-items:center;gap:6px;transition:transform .15s,background .2s,border-color .2s}
.chip:hover{border-color:var(--muted)}.chip:active{transform:scale(.96)}
.hint{order:4;margin:0;font-size:calc(12px * var(--ui-small,1));color:var(--muted);display:flex;align-items:center;gap:6px;padding:0 6px}
.msg{max-width:92%;padding:10px 14px;border-radius:18px;font-size:calc(15px * var(--ui-body,1));animation:rise .25s var(--ease) both}
.msg.user{align-self:flex-end;background:var(--btn);color:var(--btn-ink);border-end-end-radius:6px}
.msg.ai{align-self:flex-start;background:var(--card);border:1px solid var(--line);border-end-start-radius:6px}
.msg small,.tag{display:block;font-size:calc(12px * var(--ui-small,1));color:var(--muted);margin-top:4px}
.typing{display:inline-flex;gap:4px;padding:4px 0}
.typing i{width:7px;height:7px;border-radius:50%;background:var(--muted);animation:blink 1s infinite}.typing i:nth-child(2){animation-delay:.15s}.typing i:nth-child(3){animation-delay:.3s}
.action{align-self:stretch;border:1.5px solid var(--amber);background:var(--amber-t);border-radius:20px;padding:14px;animation:rise .3s var(--ease) both}
.action .lbl{display:flex;align-items:center;gap:6px;font-size:calc(12px * var(--ui-small,1));font-weight:700;color:var(--amber-text);text-transform:uppercase;letter-spacing:.04em;margin-bottom:6px}
.action p{margin:0 0 12px;font-size:calc(16px * var(--ui-body,1));font-weight:600}
.action .row{display:flex;gap:8px}
.action.done{border-color:var(--green);background:var(--green-t)}.action.done .lbl{color:var(--green)}
.action.cancel{border-color:var(--line);background:var(--card2)}.action.cancel .lbl{color:var(--muted)}
.btn{min-height:46px;border-radius:14px;border:1px solid var(--line);background:var(--card);padding:0 18px;font-weight:600;display:inline-flex;align-items:center;justify-content:center;gap:8px;transition:transform .15s,background .2s,opacity .2s}
.btn:active{transform:scale(.96)}
.btn.pri{background:var(--btn);color:var(--btn-ink);border-color:transparent}
.btn.ai{background:var(--amber);color:var(--amber-ink);border-color:transparent}
.btn.grow{flex:1}.btn[disabled]{opacity:.45;pointer-events:none}
.linkbtn{background:none;border:0;padding:0;color:var(--blue);text-decoration:underline;font-weight:600;text-align:start}
/* sections */
main{display:flex;flex-direction:column;gap:20px;padding-top:6px}
.sec-h{display:flex;align-items:baseline;justify-content:space-between;margin:0 2px 10px}
h2{font-size:calc(13px * var(--ui-small,1));letter-spacing:.06em;text-transform:uppercase;color:var(--muted);margin:0;font-weight:700}
&[lang=he] h2{letter-spacing:0;text-transform:none;font-size:calc(15px * var(--ui-body,1))}
.brief{position:relative;border-radius:26px;padding:20px 20px 18px;background:linear-gradient(135deg,var(--amber-t),var(--card) 70%);border:1px solid var(--line);box-shadow:var(--shadow);overflow:hidden}
.brief .eye{display:flex;align-items:center;gap:8px;color:var(--amber-text);font-weight:700;font-size:calc(13px * var(--ui-small,1));margin-bottom:8px}
.brief .eye .i{animation:twinkle 3s ease-in-out infinite}
.brief p{margin:0;font-size:calc(20px * var(--ui-body,1));line-height:1.4;font-weight:550;letter-spacing:-.005em;animation:fade .4s both}
.brief .meta{margin-top:10px;font-size:calc(12px * var(--ui-small,1));color:var(--muted)}
.strip{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.pill{background:var(--card);border:1px solid var(--line);border-radius:20px;padding:12px;display:flex;flex-direction:column;gap:2px;font-size:calc(13px * var(--ui-small,1));color:var(--muted);min-width:0}
.pill b{font-size:calc(17px * var(--ui-body,1));color:var(--text);display:flex;align-items:center;gap:6px;flex-wrap:wrap}
.dot{width:9px;height:9px;border-radius:50%;background:var(--green);box-shadow:0 0 0 3px var(--green-t)}
.attn{display:flex;gap:8px;overflow-x:auto;scrollbar-width:none;padding-bottom:2px}
.attn::-webkit-scrollbar{display:none}
.achip{white-space:nowrap;display:inline-flex;align-items:center;gap:8px;min-height:44px;padding:0 16px;border-radius:999px;border:1px solid transparent;font-weight:600;font-size:calc(14px * var(--ui-body,1));animation:rise .3s var(--ease) both}
.achip.warn{background:var(--amber-t);color:var(--amber-text);border-color:var(--amber)}
.achip.heat{background:var(--heat-t);color:var(--heat);border-color:var(--heat)}
.achip.off{background:var(--warn-t);color:var(--warn);border-color:var(--warn)}
.achip.ok{background:var(--green-t);color:var(--green);border-color:var(--green)}
.sc-note{font-size:calc(12px * var(--ui-small,1));color:var(--muted);margin:8px 2px 0}
.sugg{border-radius:24px;border:1px dashed var(--amber);background:var(--card);padding:16px;display:flex;flex-direction:column;gap:12px;transition:opacity .3s,transform .3s}
.sugg.gone{opacity:0;transform:scale(.97)}
.sugg .eye{display:flex;align-items:center;gap:8px;color:var(--amber-text);font-weight:700;font-size:calc(13px * var(--ui-small,1))}
.sugg p{margin:0;font-size:calc(16px * var(--ui-body,1))}
.sugg .row{display:flex;gap:8px;flex-wrap:wrap}
/* rooms */
.rooms{display:grid;grid-template-columns:1fr;gap:22px}
.room-h{display:flex;align-items:baseline;gap:8px;margin:0 2px 10px}
.room-h b{font-size:calc(19px * var(--ui-body,1));letter-spacing:-.01em}.room-h span{font-size:calc(13px * var(--ui-small,1));color:var(--muted)}
.tiles{display:grid;grid-template-columns:1fr 1fr;gap:12px}
.tile:last-child:nth-child(odd){grid-column:span 2}
.tile{--c:var(--mute);--ct:var(--mute-t);position:relative;background:var(--card);border:1px solid var(--line);border-radius:24px;box-shadow:var(--shadow);min-height:140px;transition:background .3s,border-color .3s,transform .2s,box-shadow .3s}
.tile:hover{transform:translateY(-2px)}
.t-heat{--c:var(--heat);--ct:var(--heat-t)}.t-media{--c:var(--blue);--ct:var(--blue-t)}.t-green{--c:var(--green);--ct:var(--green-t)}
.tile.on{background:linear-gradient(160deg,var(--ct),var(--card) 85%);border-color:var(--c)}
.tile.warn{border-color:var(--amber)}
.tile.flash{animation:flash 1.2s var(--ease)}
.tile-main{display:flex;flex-direction:column;align-items:flex-start;gap:4px;width:100%;min-height:140px;background:none;border:0;padding:14px;text-align:start;border-radius:24px}
.ico{position:relative;width:48px;height:48px;border-radius:50%;background:var(--ct);color:var(--c);display:grid;place-items:center;margin-bottom:auto;transition:background .3s,color .3s}
.tile.on .ico{background:var(--c);color:var(--ink-on)}
.ring{position:absolute;inset:-5px;width:58px;height:58px;transform:rotate(-90deg);pointer-events:none}
.ring circle{fill:none;stroke-width:3.5;stroke-linecap:round}
.ring .rb{stroke:var(--line);opacity:0}.tile.on .ring .rb{opacity:.6}
.ring .rf{stroke:var(--c);transition:stroke-dashoffset 1s linear,opacity .3s;opacity:0}.tile.on .ring .rf{opacity:1}
.tname{font-weight:650;font-size:calc(16px * var(--ui-body,1));margin-top:10px;line-height:1.2}
.tstat{font-size:calc(13px * var(--ui-small,1));color:var(--muted);line-height:1.3}
.tile.on .tstat{color:var(--text)}
.tile-act{position:absolute;top:12px;inset-inline-end:12px;width:44px;height:44px;border-radius:50%;border:1px solid var(--line);background:var(--card);display:grid;place-items:center;transition:transform .15s,background .2s,color .2s}
.tile-act:active{transform:scale(.88)}
.tile-act.on{background:var(--c);color:var(--ink-on);border-color:transparent}
.badge{display:inline-flex;align-items:center;gap:4px;font-size:calc(11px * var(--ui-small,1));font-weight:700;padding:3px 8px;border-radius:999px;background:var(--mute-t);color:var(--muted);margin-top:6px}
.badge.soon{background:var(--amber-t);color:var(--amber-text)}
.badge.safe{background:var(--green-t);color:var(--green)}
.mini{display:flex;gap:4px;margin-top:8px;width:100%}
.mini i{flex:1;height:6px;border-radius:3px;background:var(--line);position:relative;overflow:hidden}
.mini i b{position:absolute;inset:0;inset-inline-end:auto}
.tile.preview{border-style:dashed}
.tile.preview .ico{background:var(--mute-t);color:var(--muted)}
/* activity */
.card{background:var(--card);border:1px solid var(--line);border-radius:24px;box-shadow:var(--shadow);padding:16px}
.tl{list-style:none;margin:0;padding:0;display:flex;flex-direction:column}
.tl li{display:grid;grid-template-columns:44px 1fr;gap:12px;padding:10px 0;position:relative;animation:fade .3s both}
.tl li+li{border-top:1px solid var(--line)}
.av{width:40px;height:40px;border-radius:50%;display:grid;place-items:center;background:var(--blue-t);color:var(--blue)}
.av.ai{background:var(--amber-t);color:var(--amber-text);box-shadow:inset 0 0 0 1.5px var(--amber)}
.av.rule{background:var(--green-t);color:var(--green)}.av.dev{background:var(--mute-t);color:var(--muted)}
.who{font-size:calc(12px * var(--ui-small,1));font-weight:700;color:var(--muted);display:flex;gap:8px;align-items:center}
.who time{font-weight:500;font-variant-numeric:tabular-nums}
.tl p{margin:2px 0 0;font-size:calc(15px * var(--ui-body,1))}
.two{display:grid;gap:16px;grid-template-columns:1fr}
.access{display:flex;flex-direction:column;gap:10px}
.access .row{display:flex;align-items:center;gap:12px}
.footer{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between;font-size:calc(13px * var(--ui-small,1));color:var(--muted);padding:6px 4px 0}
.footer .ok{display:inline-flex;gap:6px;align-items:center}
/* sheet */
.scrim{position:fixed;inset:0;background:rgba(8,10,14,.5);opacity:0;pointer-events:none;transition:opacity .25s;z-index:60}
.scrim.open{opacity:1;pointer-events:auto}
.sheet{position:fixed;z-index:70;background:var(--card);color:var(--text);inset-inline:0;bottom:0;max-height:90vh;overflow:auto;border-radius:28px 28px 0 0;
  transform:translateY(105%);transition:transform .28s var(--ease);padding:8px 18px calc(24px + env(safe-area-inset-bottom));box-shadow:0 -10px 40px rgba(0,0,0,.25);visibility:hidden}
.sheet.open{transform:none;visibility:visible}
.grab{width:42px;height:5px;border-radius:3px;background:var(--line);margin:4px auto 10px}
.sh-h{display:flex;align-items:flex-start;justify-content:space-between;gap:12px;margin-bottom:12px}
.sh-h h3{margin:0;font-size:calc(22px * var(--ui-heading,1));letter-spacing:-.01em}.sh-h p{margin:2px 0 0;color:var(--muted);font-size:calc(14px * var(--ui-body,1))}
.blk{margin-top:16px}.blk>h4{margin:0 0 8px;font-size:calc(12px * var(--ui-small,1));letter-spacing:.06em;text-transform:uppercase;color:var(--muted)}
&[lang=he] .blk>h4{letter-spacing:0;text-transform:none;font-size:calc(14px * var(--ui-body,1))}
.merge{display:inline-flex;gap:6px;align-items:center;font-size:calc(12px * var(--ui-small,1));color:var(--muted);background:var(--mute-t);padding:4px 10px;border-radius:999px}
.bigring{position:relative;width:176px;height:176px;margin:8px auto;display:grid;place-items:center;text-align:center}
.bigring svg{position:absolute;inset:0;width:100%;height:100%;transform:rotate(-90deg)}
.bigring circle{fill:none;stroke-width:9;stroke-linecap:round}
.bigring .rb{stroke:var(--mute-t)}.bigring .rf{stroke:var(--heat);transition:stroke-dashoffset 1s linear}
.bigring b{font-size:calc(34px * var(--ui-heading,1));font-variant-numeric:tabular-nums;display:block;letter-spacing:-.02em}
.bigring span{font-size:calc(13px * var(--ui-small,1));color:var(--muted)}
.picks{display:grid;grid-template-columns:repeat(4,1fr);gap:8px}
.pick{min-height:48px;border-radius:14px;border:1px solid var(--line);background:var(--card2);font-weight:650;transition:all .2s}
.pick[aria-pressed=true]{background:var(--heat);color:var(--ink-on);border-color:transparent}
.stats{display:grid;grid-template-columns:repeat(3,1fr);gap:8px}
.stat{background:var(--card2);border-radius:16px;padding:12px}.stat small{color:var(--muted);font-size:calc(12px * var(--ui-small,1));display:block}
.stat b{font-size:calc(20px * var(--ui-body,1));font-variant-numeric:tabular-nums}
.spark:not(.i){width:100%;height:56px;display:block;margin-top:8px}
.spark:not(.i) polyline{fill:none;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}
.wide{width:100%;margin-top:10px}
.np{display:flex;gap:14px;align-items:center;background:var(--card2);border-radius:20px;padding:12px}
.art{width:68px;height:68px;border-radius:16px;flex:none;background:linear-gradient(135deg,#6366f1,#ec4899 60%,#f59e0b)}
.np .t{flex:1;min-width:0}.np b{display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}.np small{color:var(--muted)}
.vol{display:flex;align-items:center;gap:10px}.vol input{flex:1;height:36px;accent-color:var(--blue)}.vol output{width:36px;text-align:end;font-variant-numeric:tabular-nums}
.seg{display:flex;flex-wrap:wrap;gap:8px}
.seg button{min-height:44px;padding:0 16px;border-radius:999px;border:1px solid var(--line);background:var(--card2);font-weight:600}
.seg button[aria-checked=true],.seg button[aria-pressed=true]{background:var(--blue);color:var(--ink-on);border-color:transparent}
.dpad{display:grid;grid-template-columns:repeat(3,60px);gap:8px;justify-content:center;margin:6px auto}
.dpad button{height:60px;border-radius:18px;border:1px solid var(--line);background:var(--card2);display:grid;place-items:center;font-weight:700}
.dpad button:active{background:var(--blue);color:var(--ink-on)}
.dpad .ok{border-radius:50%;background:var(--blue);color:var(--ink-on)}
.gauges{display:flex;flex-direction:column;gap:12px}
.gauge{display:grid;grid-template-columns:70px 1fr 44px;gap:10px;align-items:center;font-size:calc(14px * var(--ui-body,1))}
.gauge .bar{height:12px;background:var(--mute-t);border-radius:6px;overflow:hidden}
.gauge .bar i{display:block;height:100%;border-radius:6px;transition:width .6s var(--ease)}
.gauge b{text-align:end;font-variant-numeric:tabular-nums}
.gauge.low{color:var(--amber-text)}
.flag{display:flex;gap:8px;align-items:center;background:var(--amber-t);color:var(--amber-text);border-radius:14px;padding:10px 12px;font-size:calc(14px * var(--ui-body,1));font-weight:600;margin-top:12px}
.map{height:150px;border-radius:20px;background:var(--card2);border:1px dashed var(--line);display:grid;place-items:center}
details{background:var(--card2);border-radius:16px;padding:0 14px}
summary{min-height:48px;display:flex;align-items:center;justify-content:space-between;cursor:pointer;font-weight:600;font-size:calc(14px * var(--ui-body,1));list-style:none}
summary::-webkit-details-marker{display:none}
details[open] summary .i{transform:rotate(90deg)}summary .i{transition:transform .2s}
details dl{margin:0 0 12px;display:grid;grid-template-columns:1fr auto;gap:6px 12px;font-size:calc(14px * var(--ui-body,1))}
details dt{color:var(--muted)}details dd{margin:0;font-weight:600}
.switch{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:48px}
.recent{list-style:none;margin:0;padding:0;font-size:calc(14px * var(--ui-body,1));display:flex;flex-direction:column;gap:6px}
.recent li{display:flex;gap:8px}.recent time{color:var(--muted);font-variant-numeric:tabular-nums;flex:none}
.steps{padding-inline-start:20px;margin:0;display:flex;flex-direction:column;gap:8px}
.spin{width:18px;height:18px;border-radius:50%;border:2.5px solid currentColor;border-top-color:transparent;animation:spin .8s linear infinite}
.toast{position:fixed;inset-inline:0;bottom:calc(var(--askh,150px) + 14px);display:flex;justify-content:center;z-index:80;pointer-events:none}
.toast div{background:var(--btn);color:var(--btn-ink);padding:12px 18px;border-radius:16px;font-weight:600;font-size:calc(14px * var(--ui-body,1));box-shadow:var(--shadow);animation:rise .25s var(--ease) both;max-width:90vw}
@keyframes rise{from{opacity:0;transform:translateY(8px)}to{opacity:1;transform:none}}
@keyframes fade{from{opacity:0}to{opacity:1}}
@keyframes blink{50%{opacity:.25}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes pulse{50%{box-shadow:0 0 0 8px rgba(180,35,24,.25)}}
@keyframes twinkle{50%{transform:scale(1.18) rotate(8deg);opacity:.75}}
@keyframes flash{0%,60%{box-shadow:0 0 0 0 var(--c)}30%{box-shadow:0 0 0 8px color-mix(in srgb,var(--c) 35%,transparent)}100%{box-shadow:var(--shadow)}}
@media (min-width:640px){.strip{max-width:640px}.two{grid-template-columns:1.4fr 1fr}}
@media (min-width:900px){
  &{padding-bottom:40px}
  .ask{position:sticky;top:10px;bottom:auto;padding:0;margin:4px 0 8px}
  .ask-inner{padding:8px}
  .ask-panel{position:absolute;top:calc(100% + 8px);inset-inline:0;order:5;background:var(--card);border:1px solid var(--line);border-radius:24px;box-shadow:var(--shadow);padding:12px;z-index:5}
  .toast{bottom:24px}
  .rooms{grid-template-columns:repeat(2,1fr);gap:18px}
  .room{background:var(--panel);border:1px solid var(--line);border-radius:30px;padding:16px}
  .sheet{inset-inline:auto;inset-inline-end:0;top:0;bottom:0;width:440px;max-height:none;border-radius:0;border-start-start-radius:28px;border-end-start-radius:28px;transform:translateX(calc(var(--dir)*105%));padding-top:22px}
  .grab{display:none}
}
@media (min-width:1240px){.rooms{grid-template-columns:repeat(3,1fr)}.tile{min-height:150px}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation-duration:.01ms!important;animation-iteration-count:1!important;transition-duration:.01ms!important}}

&{padding-bottom:40px;min-height:100%}
.sheet{visibility:visible;transform:none;animation:sheetUp .28s var(--ease) both}
.scrim{opacity:1;pointer-events:auto;animation:fade .25s both}
.toast{bottom:24px}
.tile-act:disabled,.btn:disabled,.pick:disabled,.seg button:disabled{opacity:.5;cursor:not-allowed}
.tile.pending{opacity:.75}
.tile .tile-main{cursor:pointer}
.tile.ro .badge{margin-top:6px}
.tile[draggable=true]{cursor:grab}
.tile.dragover{outline:3px dashed var(--blue);outline-offset:2px}
.tile.dragging{opacity:.5}
.ibtn.sel{background:var(--btn);color:var(--btn-ink)}
.fieldrow{display:flex;gap:8px;flex-wrap:wrap}
.fieldrow input,.fieldrow select{flex:1;min-width:0;min-height:44px;border-radius:14px;border:1px solid var(--line);background:var(--card2);color:var(--text);padding:0 12px;font:inherit}
.toggle{width:52px;height:32px;border-radius:16px;border:1px solid var(--line);background:var(--mute-t);position:relative;padding:0;flex:none}
.toggle::after{content:"";position:absolute;top:3px;inset-inline-start:3px;width:24px;height:24px;border-radius:50%;background:var(--muted);transition:inset-inline-start .2s}
.toggle[aria-checked=true]{background:var(--green)}
.toggle[aria-checked=true]::after{inset-inline-start:23px;background:#fff}
.confirmbox{border:1.5px solid var(--amber);background:var(--amber-t);border-radius:16px;padding:12px;margin-top:10px}
.confirmbox p{margin:0 0 10px}
.err{color:var(--warn)}
.alert{display:flex;gap:12px;align-items:center;justify-content:space-between;flex-wrap:wrap;background:var(--warn-t);color:var(--warn);border:1px solid var(--warn);border-radius:20px;padding:14px 16px}
.alert b{display:block}
.alert.info{background:var(--amber-t);color:var(--amber-text);border-color:var(--amber)}
.livedot{display:inline-flex;align-items:center;gap:6px;font-size:calc(12px * var(--ui-small,1));color:var(--muted)}
.livedot i{width:8px;height:8px;border-radius:50%;background:var(--muted)}
.livedot.live i{background:var(--green)}
.card .ext a{color:var(--blue)}
.al-h{margin:0;font-weight:700}
.ask-slot[hidden]{display:none}
.sheet h3:focus{outline:none}
.sheet .room-pick{margin-top:8px}
.imgart{object-fit:cover}
.dpad button:disabled{opacity:.45}
.rm-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:8px;margin-top:8px}
.rm-grid button{min-height:48px;border-radius:14px;border:1px solid var(--line);background:var(--card2);font-weight:600}
.rm-grid button:disabled{opacity:.45}
.vac-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}
.vac-facts{display:grid;grid-template-columns:auto 1fr;gap:4px 12px;margin:10px 0 0;font-size:calc(14px * var(--ui-body,1))}
.vac-facts dt{color:var(--muted)}.vac-facts dd{margin:0;font-weight:600}
.vac-err{background:var(--warn-t);color:var(--warn);margin:0 0 10px}
.vac-stats{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px}
.vac-note{margin:8px 0 0;font-size:calc(13px * var(--ui-small,1));color:var(--muted)}
.vac-chips{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}
.vchip{display:flex;flex-direction:column;gap:2px;border-radius:14px;padding:8px 12px;border:1px solid var(--line);background:var(--card2);font-size:calc(13px * var(--ui-small,1));min-width:0}
.vchip .vchip-l{color:var(--muted)}.vchip b{font-size:calc(14px * var(--ui-body,1))}
.vchip.ok{border-color:var(--green);background:var(--green-t)}
.vchip.warn{border-color:var(--amber);background:var(--amber-t);color:var(--amber-text)}.vchip.warn .vchip-l{color:var(--amber-text)}
.sr-only{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.vac-rooms{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.vroom{min-height:44px;padding:0 14px;border-radius:999px;border:1px solid var(--line);background:var(--card2);font-weight:600;display:inline-flex;align-items:center;gap:8px}
.vroom.on{background:var(--blue);color:var(--ink-on);border-color:transparent}
.vroom[disabled]{opacity:.45}
.vorder{font-style:normal;font-size:12px;min-width:20px;height:20px;border-radius:10px;background:var(--ink-on);color:var(--blue);display:inline-grid;place-items:center}
.vac-rooms+.vac-note+.btn,.vac-note+.btn{margin-top:10px}
.vac-map{display:block;width:100%;max-height:420px;object-fit:contain;border-radius:16px;background:var(--card2);border:1px solid var(--line)}
@keyframes sheetUp{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}
@keyframes sheetIn{from{transform:translateX(calc(var(--dir)*40px));opacity:0}to{transform:none;opacity:1}}
@media (min-width:900px){.sheet{animation-name:sheetIn;transform:none}}
@media (prefers-reduced-motion:reduce){.sheet,.scrim{animation:none}}
}`;
