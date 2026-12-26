/**
 * @fileoverview Styles of the network card and view: always dark glass with cyan and teal
 * light, whatever the Home theme. Logical properties, so Hebrew mirrors by itself.
 * @module Contacts/home/network/networkStyles
 */

export const NET_CSS = `.net-root{
&{--n-bg:#05090f;--n-panel:rgba(13,22,34,.82);--n-line:rgba(34,211,238,.22);--n-text:#e2f3f8;--n-muted:#8aa7b5;
  --n-cyan:#22d3ee;--n-teal:#2dd4bf;--n-amber:#fbbf24;--n-red:#f87171;color:var(--n-text);line-height:1.4;
  font-family:"Segoe UI","Rubik",system-ui,"Noto Sans Hebrew",sans-serif}
*{box-sizing:border-box}
h1{font-size:calc(22px * var(--ui-heading,1));margin:0;letter-spacing:.02em}
h3{font-size:calc(14px * var(--ui-body,1));margin:0 0 6px}
h4{font-size:calc(12px * var(--ui-small,1));margin:12px 0 6px;color:var(--n-muted)}
.net-h{font-size:calc(13px * var(--ui-small,1));letter-spacing:.08em;text-transform:uppercase;color:var(--n-cyan);margin:0 0 10px;font-weight:700}
.num{font-family:ui-monospace,"Cascadia Mono",Consolas,monospace;font-variant-numeric:tabular-nums}
.nmuted{color:var(--n-muted);font-size:calc(12px * var(--ui-small,1))}
.nrow{display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}
.nrow .net-h{margin:0}
.nbtn{display:inline-flex;align-items:center;justify-content:center;min-height:44px;padding:0 16px;border-radius:12px;border:1px solid var(--n-line);
  background:rgba(34,211,238,.08);color:var(--n-text);font:inherit;font-weight:600;text-decoration:none;cursor:pointer}
.nbtn:disabled{opacity:.45;cursor:default}
.nbtn[aria-pressed=true]{background:var(--n-cyan);color:#04121a}
.nbtn:focus-visible,.nsort:focus-visible,input:focus-visible,.nnode:focus-visible .hit{outline:3px solid var(--n-cyan);outline-offset:2px;stroke:var(--n-cyan);stroke-width:2}
.nbanner{border:1px solid var(--n-amber);background:rgba(251,191,36,.1);color:var(--n-amber);border-radius:14px;padding:10px 14px}
.nfacts{display:grid;grid-template-columns:auto 1fr;gap:4px 14px;margin:0;font-size:calc(14px * var(--ui-body,1))}
.nfacts dt{color:var(--n-muted)}.nfacts dd{margin:0;font-weight:600}
.nfacts .good{color:var(--n-teal)}.nfacts .bad{color:var(--n-red)}
.nchip{display:inline-block;margin:12px 0 0;padding:6px 14px;border-radius:999px;border:1px solid var(--n-teal);color:var(--n-teal);font-weight:600}
.nchip.warn{border-color:var(--n-amber);color:var(--n-amber)}
.nchip.crit{border-color:var(--n-red);color:var(--n-red);background:rgba(248,113,113,.12);box-shadow:0 0 16px rgba(248,113,113,.35)}
&.ncard{background:linear-gradient(150deg,#0b1724,#05090f 70%);border:1px solid var(--n-line);border-radius:26px;padding:18px;box-shadow:0 0 28px rgba(34,211,238,.14)}
.ncard-body{display:flex;flex-wrap:wrap;gap:20px;align-items:center;margin-top:12px}
.nrates{display:flex;flex-direction:column;gap:8px;min-width:170px}
.nrates small{display:block;color:var(--n-muted)}
.nrates b{font-size:calc(28px * var(--ui-heading,1));color:var(--n-cyan);text-shadow:0 0 14px rgba(34,211,238,.55)}
.nrates em{font-size:calc(12px * var(--ui-small,1));font-style:normal;color:var(--n-muted)}
.nradar{width:130px;height:130px;flex:none}
.nradar .ring{fill:none;stroke:var(--n-line)}
.nradar .sweep{fill:rgba(45,212,191,.16);transform-origin:60px 60px;animation:nspin 5s linear infinite}
.nradar .blip{fill:var(--n-teal);filter:drop-shadow(0 0 3px var(--n-teal))}
.nradar .blip.new{fill:var(--n-amber);animation:npulse 1.4s ease-in-out infinite}
&.npage{background-color:var(--n-bg);background-image:linear-gradient(rgba(34,211,238,.055) 1px,transparent 1px),linear-gradient(90deg,rgba(34,211,238,.055) 1px,transparent 1px);background-size:32px 32px}
.nwrap{max-width:1180px;margin:0 auto;padding:18px 16px 40px}
.npage main{display:flex;flex-direction:column;gap:16px;margin-top:14px}
.npanel{background:var(--n-panel);border:1px solid var(--n-line);border-radius:20px;padding:16px;min-width:0;box-shadow:0 0 18px rgba(34,211,238,.08)}
.ncols{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:16px}
.nkpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:0}
.nkpis div{background:var(--n-panel);border:1px solid var(--n-line);border-radius:14px;padding:10px 12px}
.nkpis dt{color:var(--n-muted);font-size:calc(12px * var(--ui-small,1))}
.nkpis dd{margin:0;font-size:calc(18px * var(--ui-body,1));font-weight:700;color:var(--n-cyan)}
.nmap{margin:0}.nmap svg{width:100%;max-height:640px;display:block;direction:ltr}
.nlink{stroke:rgba(138,167,181,.14)}.nlink.on{stroke:rgba(34,211,238,.28)}
.nflow{stroke:var(--n-cyan);stroke-width:4;stroke-dasharray:10 14;animation:nflow 2s linear infinite;filter:drop-shadow(0 0 4px var(--n-cyan))}
.nflow.down{stroke:var(--n-red);animation:none}
.nfixed circle{fill:#0b1b2a;stroke:var(--n-cyan);stroke-width:2;filter:drop-shadow(0 0 8px var(--n-cyan))}
.nfixed .hub{stroke:var(--n-teal);filter:drop-shadow(0 0 12px var(--n-teal))}
.nmap text{fill:var(--n-muted);font-size:17px}.nmap .nkind{font-size:14px;text-transform:uppercase;letter-spacing:.05em}
.nnode{cursor:pointer;outline:none}.nnode .hit{fill:transparent}
.nnode .dot{fill:#1b2b3a;stroke:#52697a;stroke-width:2;opacity:.6}
.nnode.on .dot{fill:var(--n-teal);stroke:#ccfbf1;opacity:1;filter:drop-shadow(0 0 7px var(--n-teal))}
.nnode.new .dot{fill:var(--n-amber);stroke:var(--n-amber);animation:npulse 1.4s ease-in-out infinite}
.nnode.crit .dot{stroke:var(--n-red);stroke-width:5;opacity:1;filter:drop-shadow(0 0 9px var(--n-red))}
.nmapbox{position:relative}
.nbox{position:absolute;z-index:3;padding:12px 14px;border-radius:14px;border:1px solid var(--n-cyan);background:#08111b;box-shadow:0 8px 28px rgba(0,0,0,.6),0 0 18px rgba(34,211,238,.25)}
.nbox>b{display:block;margin-bottom:6px;overflow-wrap:anywhere}.nbox .nfacts{font-size:calc(13px * var(--ui-body,1))}.nbox dd{overflow-wrap:anywhere}
.nbox .nbtn{margin-top:10px;width:100%}.nbox p{margin:8px 0 0}
.nbtn.small{min-height:36px;padding:0 12px;border-radius:10px;font-size:calc(13px * var(--ui-small,1))}
.nacts{display:flex;flex-wrap:wrap;gap:6px;align-items:center;align-content:flex-start}
.nplot{position:relative;cursor:crosshair;touch-action:pan-y;outline:none}
.nplot:focus-visible{outline:3px solid var(--n-cyan);outline-offset:2px;border-radius:6px}
.nchart .cursor{stroke:var(--n-text);stroke-opacity:.6;vector-effect:non-scaling-stroke}
.ndot{position:absolute;width:9px;height:9px;margin:-4.5px 0 0 -4.5px;border-radius:50%;border:1px solid #05090f;pointer-events:none}
.ntip{position:absolute;top:4px;z-index:2;display:flex;flex-direction:column;gap:2px;padding:8px 10px;border-radius:10px;border:1px solid var(--n-line);background:#08111b;
  font-size:calc(12px * var(--ui-small,1));white-space:nowrap;pointer-events:none;box-shadow:0 6px 18px rgba(0,0,0,.5)}
.ntip i{display:inline-block;width:8px;height:8px;border-radius:2px;margin-inline-end:6px}
.nstack{grid-template-columns:1fr}.nstack dd{margin-bottom:6px}.nstack bdi{white-space:nowrap}
.q-good{color:var(--n-teal)}.q-fair{color:var(--n-amber)}.q-poor{color:var(--n-red)}
.nchip.q-fair{border-color:var(--n-amber)}.nchip.q-poor{border-color:var(--n-red)}.nchip.q-unknown{border-color:var(--n-line);color:var(--n-muted)}
p.nchip{margin:0 0 10px}
.nplain th,.nplain td{white-space:normal}.nplain tbody tr{cursor:default}
.nform{display:flex;flex-direction:column;gap:6px;margin:14px 0;padding:12px;border:1px solid var(--n-line);border-radius:14px}
.nform label{color:var(--n-muted);font-size:calc(12px * var(--ui-small,1))}
.nform input,.nform select{min-height:44px;width:100%;border-radius:12px;border:1px solid var(--n-line);background:#05090f;color:var(--n-text);padding:0 12px;font:inherit}
.nform select:focus-visible{outline:3px solid var(--n-cyan);outline-offset:2px}.nform p{margin:4px 0}
.nports,.nprotos{list-style:none;margin:0 0 10px;padding:0}.nports li{padding:2px 0}
.nprotos li{padding:6px 0;border-bottom:1px solid var(--n-line);overflow-wrap:anywhere}
.nevent{flex:1;min-width:0}.nevents li.cleared{opacity:.65}
.nlinkb{text-decoration:underline;color:var(--n-cyan)}
.nhelp{margin:8px 0 2px;padding:10px 12px;border-radius:10px;background:#08111b;color:var(--n-text)}
.nhelp dt{color:var(--n-cyan);font-weight:600;font-size:calc(12px * var(--ui-small,1))}.nhelp dd{margin:0 0 8px}
.nchart{margin:0}.nchart figcaption{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px}
.nchart svg{width:100%;height:150px;display:block}
.nchart path{fill:none;stroke-width:2;vector-effect:non-scaling-stroke;stroke-linejoin:round}
.nchart .grid{stroke:var(--n-line);vector-effect:non-scaling-stroke}
.legend{display:flex;flex-wrap:wrap;gap:10px;font-size:calc(12px * var(--ui-small,1));color:var(--n-muted)}
.legend i{display:inline-block;width:10px;height:10px;border-radius:3px;margin-inline-end:5px}
.nlist{list-style:none;margin:0;padding:0;max-height:180px;overflow:auto}
.nlist li{display:flex;justify-content:space-between;gap:12px;padding:4px 0;border-bottom:1px solid var(--n-line)}
.nfilters{display:flex;flex-wrap:wrap;gap:8px;margin-bottom:10px}
.nfilters input{flex:1;min-width:200px;min-height:44px;border-radius:12px;border:1px solid var(--n-line);background:#08111b;color:var(--n-text);padding:0 12px;font:inherit}
.nscroll{overflow-x:auto}
table{width:100%;border-collapse:collapse;font-size:calc(14px * var(--ui-body,1))}
th,td{text-align:start;padding:6px 8px;border-bottom:1px solid var(--n-line);white-space:nowrap}
thead th{color:var(--n-muted);font-weight:600}
tbody tr{cursor:pointer}tbody tr:hover{background:rgba(34,211,238,.07)}
.nsort{background:none;border:0;padding:4px 0;color:inherit;font:inherit;font-weight:600;cursor:pointer;min-height:32px}
.ntag{display:inline-block;padding:1px 8px;border-radius:999px;border:1px solid var(--n-line);color:var(--n-muted);font-size:calc(12px * var(--ui-small,1))}
.ntag.ok{color:var(--n-teal);border-color:var(--n-teal)}.ntag.amber{color:var(--n-amber);border-color:var(--n-amber);margin-inline-start:6px}
.nsort+.ntag,.ntag+.ntag{margin-inline-start:6px}
.nevents{list-style:none;margin:0;padding:0;max-height:420px;overflow:auto;display:flex;flex-direction:column;gap:6px}
.nevents li{display:flex;flex-wrap:wrap;gap:10px;padding:8px 10px;border-radius:12px;border-inline-start:3px solid var(--n-teal);background:rgba(255,255,255,.02)}
.nevents li.warning{border-color:var(--n-amber);color:var(--n-amber)}
.nevents li.critical{border-color:var(--n-red);color:var(--n-red)}
.nevents li.hot{background:rgba(248,113,113,.13);box-shadow:0 0 14px rgba(248,113,113,.3)}
.nevents b{margin-inline-end:8px}.nevents p{margin:2px 0 0;color:var(--n-text);overflow-wrap:anywhere}
.i{width:18px;height:18px;fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round;flex:none}
&.ndrawer{width:min(440px,100vw);padding:18px;background:#08111b;color:var(--n-text)}
&.ndrawer h3{margin-top:18px}
.nbar{width:100%;height:22px;display:block;border-radius:6px}
.nbar rect{fill:var(--n-teal)}.nbar .bg{fill:#132231}
@keyframes nflow{to{stroke-dashoffset:-24}}
@keyframes nspin{to{transform:rotate(360deg)}}
@keyframes npulse{50%{opacity:.35}}
@media (max-width:640px){.nevent{flex:1 1 calc(100% - 40px)}.nevents .nacts{margin-inline-start:28px}}
@media (prefers-reduced-motion:reduce){*,*::before,*::after{animation:none!important;transition:none!important}}
}`;
