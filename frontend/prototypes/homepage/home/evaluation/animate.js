// Each scene is drawn at the artwork's native coordinates for a seamless five-second loop.
window.getScene = function(index, img, ctx, width, height) {
  const TAU=Math.PI*2,W=(index===0||index>=10)?1921:1672,H=(index===0||index>=10)?819:941;
  const ivory='#fffaf1',red='#a32f40',green='#206653',gold='#dfc686';
  const mod=t=>t-Math.floor(t),bound=t=>Math.min(1,Math.max(0,t));
  const ease=t=>bound(t)**2*(3-2*bound(t)), wave=t=>Math.sin(t*TAU);
  function line(d,c,width,a=1){ctx.save();ctx.globalAlpha=a;ctx.lineWidth=width;ctx.strokeStyle=c;ctx.lineCap='round';ctx.stroke(new Path2D(d));ctx.restore()}
  function soft(x,y,r,col,alpha){
    const shade=ctx.createRadialGradient(x,y,0,x,y,r);
    shade.addColorStop(0,col);shade.addColorStop(1,col+'00');
    ctx.save();ctx.globalAlpha=alpha;ctx.fillStyle=shade;ctx.fillRect(x-r,y-r,r*2,r*2);ctx.restore();
  }
  function dot(x,y,r,col,alpha=1) {
    ctx.save();ctx.globalAlpha=alpha;ctx.fillStyle=col;ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();ctx.restore();
  }
  function check(x,y,r,u,col=ivory) {
    const f=ease(u);
    if(!f)return;
    ctx.save();ctx.translate(x,y);ctx.scale(r,r);
    ctx.strokeStyle=col;ctx.lineWidth=.235;ctx.lineCap='round';ctx.lineJoin='round';
    ctx.setLineDash([2.14*f,5]);ctx.stroke(new Path2D('M-.59 .035 L-.14 .45 L.64 -.45'));ctx.restore();
  }
  function ring(x,y,r,t,col) {
    const u=mod(t);
    ctx.save();ctx.globalAlpha=.75*wave(.5*u)**2;ctx.strokeStyle=col;ctx.lineWidth=2.2;ctx.beginPath();
    ctx.arc(x,y,r*(.52+.54*ease(u)),0,TAU);ctx.stroke();ctx.restore();
  }
  function blink(x,y,r,t) {
    const a=Math.pow(Math.max(0,wave(t)),6);
    ctx.save();ctx.translate(x,y);ctx.scale(r*a,r*a);ctx.fillStyle=ivory;
    ctx.fill(new Path2D('M0 -1 Q0 -.08 .85 0 Q.06 .06 0 1 Q-.05 .08 -.85 0 Q-.05 -.08 0 -1'));ctx.restore();
  }
  function beam(x,y,rx,ry,t){
    ctx.save();ctx.translate(x,y);ctx.beginPath();ctx.ellipse(0,0,rx,ry,0,0,TAU);ctx.clip();
    ctx.translate(4*rx*(ease(mod(t))-.5),0);ctx.rotate(.3);
    const g=ctx.createLinearGradient(-rx*.38,0,rx*.38,0);g.addColorStop(0,'#fffcee00');g.addColorStop(.52,'#fffceea3');g.addColorStop(1,'#fffcee00');
    ctx.fillStyle=g;ctx.fillRect(-rx,-ry*2,rx*2,ry*4);ctx.restore();
  }
  function pathLight(route,t,col=red,r=9){
    const path=document.createElementNS('http://www.w3.org/2000/svg','path');
    path.setAttribute('d',route);const len=path.getTotalLength(),u=mod(t),a=ease(u/.08)*ease((1-u)/.1);
    for(let i=0;i<12;i++){
      const pos=path.getPointAtLength(Math.max(0,u*len-i*r*.54));
      dot(pos.x,pos.y,r*(1-i/12),col,a*(1-i/12));if(!i)soft(pos.x,pos.y,3*r,col,.42*a);
    }
  }
  function floatPiece(poly,dx,dy,sx,sy,sw,sh){
    const shape=new Path2D(poly);
    ctx.save();ctx.clip(shape);ctx.drawImage(img,sx,sy,sw,sh,0,0,W,H);ctx.restore();
    ctx.save();ctx.translate(dx,dy);ctx.clip(shape);ctx.drawImage(img,0,0,W,H);ctx.restore();
  }
  function scene(t){
    if(index===10) {
      // The marked row and source ledger are linked by the same trace.
      const u=mod(t);
      const intervals=[0, .13, .26];
      for(const [i,start] of intervals.entries()){
        const intensity=ease((u-start)/.08)*ease((start+.26-u)/.10);
        soft(268,548+i*39,47,'#d5c9a9',.64*intensity);
        dot(221,548+i*39,4,green,intensity);
      }
      ctx.save();ctx.globalAlpha=ease((u-.19)/.12)*ease((.87-u)/.15);
      ctx.fillStyle='#a32f40';ctx.fillRect(340,587,91*ease((u-.24)/.23),8);ctx.restore();
      pathLight('M1490 603 L1558 579 L1622 553',u+.66,'#a32f40',8);
      for(const [i,x] of [1490,1558,1622].entries()){
        const y=[603,579,553][i];
        ring(x,y,29,u-i*.14, i===1?'#c89844':'#44558b');
      }
      const progress=mod(u+.38);
      ctx.save();ctx.translate(1578,698);ctx.rotate(.225);ctx.fillStyle='#ffdb8b';
      ctx.globalAlpha=.84*ease((1-progress)/.16);ctx.fillRect(0,-3,49*ease(progress/.42),8);ctx.restore();
      blink(1624,705,u-.42,15);
      for(let i=0;i<2;i++){
        const q=mod(t+.5*i);const x=412+14*i,y=718-42*q;
        line('M'+x+' '+y+' q-10 -12 0 -22 t0 -20',ivory,2.8,Math.sin(Math.PI*q)**2*.8);
      }
      return;
    }

    if(index===11){
      // The two traces finish on the same case; a check appears on the returned sheet.
      const q=mod(t);
      const upper='M1460 606 C1483 602 1492 572 1514 578 S1541 616 1570 596 S1586 571 1615 580 Q1640 591 1658 570';
      const lower='M1460 626 C1484 623 1494 593 1516 603 S1542 634 1573 611 S1596 585 1617 591 Q1637 596 1659 578';
      pathLight(upper,q,'#717986',7);
      pathLight(lower,q*1.18,'#44558b',8);
      const done=ease((q-.52)/.15)*ease((1-q)/.08);
      dot(1643,545,17,'#f5f1eb');
      dot(1643,545,16,green,done);
      check(1643,545,13,done);
      ring(1643,545,32,q-.35,green);
      ring(339,614,33,q-.52,'#688879');
      blink(357,603,q-.53,17);
      const phase=mod(q+.25);
      for(let i=0;i<2;i++){
        const u=mod(phase+i*.5);
        line('M'+(775+10*i)+' '+(543-40*u)+' q-8 -10 0 -17 t0 -20',ivory,2.2,Math.sin(Math.PI*u)**2*.88);
      }
      return;
    }
    if(index===0){
      // The report desks run the same checks with a slight time offset.
      for(const [x,y,shift] of [[307,538,0],[1613,538,.43]]){
        const u=mod(t-shift);
        const show=ease((u-.15)/.13)*ease((.93-u)/.12);
        dot(x,y,12.6,'#f5f2ee');
        dot(x,y,11.9,'#216653',show);
        check(x,y,9.8,bound((u-.24)/.092)*show);
        ring(x,y,23,u+.08,green);
      }
      // Compare matching samples. Opposing traces follow each other with a short delay.
      const bars=[[263,636,0],[350,636,.1],[1469,638,.32],[1558,638,.42]];
      for(const [i,[x,base,delay]] of bars.entries()){
        const u=mod(t-delay);
        ctx.save();
        ctx.beginPath();ctx.rect(x-2,base-40,55,43);ctx.clip();
        if(i===1){ctx.beginPath();ctx.moveTo(347,592);ctx.lineTo(402,592);ctx.lineTo(387,640);ctx.lineTo(347,640);ctx.clip()}
        ctx.fillStyle='#f6f2ed';ctx.fillRect(x-3,base-40,59,44);
        for(let k=0;k<3;k++){
          const active=ease((u-k*.045)/.18)*ease((1-u)/.18);
          ctx.fillStyle=i%2?'#48568a':'#777980';
          const barH=(13+10*k+(i%2)*2)*(.25+.75*active);
          ctx.fillRect(x+16*k,base-barH,13,barH);
        }
        ctx.restore();
      }
      soft(97,215,152,'#fff0c5',.23+.085*wave(t));soft(1841,214,150,'#fff0c5',.22+.075*wave(t+.16));
      for(const [x,y] of [[210,711],[1642,726]]){
        for(let i=0;i<2;i++){
          const u=mod(t+i*.48);const lift=45*u;
          ctx.save();ctx.globalAlpha=.68*wave(u*.5)**2;ctx.strokeStyle='#fffdf5';ctx.lineWidth=2;
          ctx.beginPath();ctx.moveTo(x+i*9,y-lift);ctx.bezierCurveTo(x-6+i*9,y-lift-9,x+8+i*9,y-lift-13,x+i*9,y-lift-22);ctx.stroke();ctx.restore();
        }
      }
      return;
    }
    if(index===1){
      const dy=-13*wave(t);
      floatPiece('M1061 353L1134 326L1164 413L1097 440Z',-6*wave(t),dy,50,0,350,600);
      floatPiece('M1146 302L1232 299L1232 402L1160 403Z',0,-12+12*wave(t+.1),50,0,350,600);
      floatPiece('M1245 326L1320 351L1283 440L1214 411Z',6*wave(t),-dy,50,0,350,600);
      const u=mod(t+.16),lift=-12+12*wave(t+.1);
      ctx.save();ctx.translate(1112-6*wave(t),382+dy);ctx.rotate(-.375);
      blink(0,-36,t+.17,15);
      ctx.restore();
      soft(1188,352+lift,68,'#dfc686',.15+.15*wave(t-.06));
      blink(1222,319+lift,t-.1,18);blink(1294+6*wave(t),371-dy,t-.4,12);
      return;
    }

    if(index===2){
      // Three checks are connected by the winding path.
      const route='M811 934 Q915 787 1110 777 C1480 745 1606 656 1486 584 C1269 449 875 494 890 377 C898 254 1140 313 1321 193';
      pathLight(route,t,red,11);
      for(const [i,[x,y]] of [[1114,652],[1028,409],[1060,240]].entries()){
        const u=mod(t+.14-i*.29);soft(x,y,77,'#ffcf79',.28*Math.max(0,wave(u)));blink(x+45,y-38,u,18);
      }
      return;
    }
    if(index===3){
      const u=mod(t+.09);
      const marks=[[965,629],[1086,626],[1280,633],[1490,630]];
      for(const [i,[x,y]] of marks.entries()){
        const a=mod(u-i*.157);
        ctx.save();ctx.translate(x,y);ctx.scale(1,.46);ring(0,0,72,a,ivory);ctx.restore();
        soft(x,y,75,gold,.20*Math.max(0,wave(a)));
      }
      const x=1547,y=581;
      soft(x,y,32,red,.48*Math.max(0,wave(t)));
      blink(x,y,t-.1,17);
      // Very slight falling accents, like the leaves in the surrounding landscape.
      for(let i=0;i<3;i++){
        const p=mod(t+i/3);
        ctx.save();ctx.translate(847+wave(p+i)*11,425+p*158);ctx.rotate(.4+wave(p)*.5);
        ctx.globalAlpha=Math.sin(Math.PI*p)**2*.45;ctx.fillStyle=['#89a68d','#d1c18d','#789478'][i];
        ctx.beginPath();ctx.ellipse(0,0,4,8,0,0,TAU);ctx.fill();ctx.restore();
      }
      return;
    }
    if(index===4){
      const a='M1190 226 L1255 201 L1318 177 L1384 165 L1451 132 L1529 114 L1603 81';
      const b='M1190 263 L1255 243 L1318 224 L1384 218 L1451 193 L1529 167 L1603 138';
      pathLight(a,t,'#44558b',7);pathLight(b,t,'#687587',7);
      ring(1451,132,49,t-.34,red);soft(1451,132,34,red,.35*Math.max(0,wave(t-.4)));
      for(let i=0;i<2;i++){
        const p=mod(t+i*.5),x=1320+i*18,y=660-p*62;
        ctx.save();ctx.globalAlpha=.5*Math.sin(Math.PI*p)**2;
        line('M'+x+' '+y+'q-12 -13 0 -24 t0 -24',ivory,2,.36*Math.sin(Math.PI*p)**2);ctx.restore();
      }
      return;
    }
    if(index===5){
      const u=mod(t);
      soft(995,168,165,'#fff1a9',.17+.07*wave(t));
      ctx.save();
      ctx.translate(1246,660);ctx.rotate(.263);
      ctx.fillStyle='rgba(255,234,170,.77)';
      ctx.fillRect(0,-5,145*ease((u-.10)/.32)*ease((1-u)/.13),13);
      ctx.restore();
      pathLight('M1249 663 Q1316 674 1384 699',u,red,6);
      ring(1191,394,48,u-.21,ivory);blink(1215,375,u-.31,19);
      check(1369,614,20,ease((u-.52)/.12)*ease((1-u)/.15),green);
      return;
    }
    if(index===6){
      // Three coloured month blocks in the annual overview match the three on the sheet.
      for(const [i,[a,b]] of [[1385,327],[1471,323],[1563,318]].entries()){
        const u=mod(t-.135*i);
        const glow=ease((u-.08)/.14)*ease((.64-u)/.14);
        soft(a,b,72,'#fff1bd',glow*.7);
        ctx.save();ctx.globalAlpha=glow;
        check(a,b,22,ease((u-.14)/.12),ivory);ctx.restore();
        const x=1031-10*i,y=373+47*i;
        soft(x,y,40,'#fff0be',glow*.65);
        blink(x+28,y-6,u,13);
      }
      return;
    }
    if(index===7){
      const u=mod(t),a=.08+.92*ease((u-.15)/.42)*ease((.94-u)/.17);
      const chart='M1531 374 L1571 376 L1551 510 L1510 506Z';
      ctx.save();ctx.clip(new Path2D(chart));
      ctx.fillStyle='#fff0d5';ctx.fillRect(1500,365,88,165);
      ctx.beginPath();ctx.rect(1490,514-a*147,96,155);ctx.clip();
      ctx.drawImage(img,0,0,W,H);ctx.restore();
      const indexPoint=1091;
      ring(indexPoint,250,43,u+.02,gold);
      blink(1101,234,t+.17,19);
      for(let j=0;j<8;j++){
        const v=mod(t-.045*j-.06);
        const bright=Math.max(0,1-Math.abs(v-.15)*9);
        soft(1350,595-17*j,41,'#ffdb9c',bright*.43);
      }
      blink(1440,123,t-.38,13);
      return;
    }
    if(index===8){
      const u=mod(t);
      const left=1277, right=1456;
      const y=561;
      ring(left,y,36,u+.15,red);
      pathLight('M1277 561 L1456 561',u,red,8);
      ring(right,y,35,u-.37,red);
      const a=ease((u-.54)/.12)*ease((1-u)/.14);
      ctx.save();ctx.globalAlpha=a;check(1484,509,18,ease((u-.54)/.15),green);ctx.restore();
      soft(997,249,83,gold,.08+.07*wave(t));
      for(let i=0;i<2;i++){
        const v=mod(t+i*.5),x=1253+i*14,z=713-57*v;
        line('M'+x+' '+z+' q-9 -10 0 -22 t0 -21',ivory,2,Math.sin(v*Math.PI)**2*.53);
      }
      for(const [i,x] of [803,1144,1276,1357,1412].entries())soft(x,388-17*wave(i*.22),8,gold,.47*(1+wave(t+i*.19)));
      return;
    }
    if(index===9){
      pathLight('M1100 262 C1133 164 1263 157 1314 268',t+.07,red,8);
      pathLight('M1304 431 C1269 541 1132 496 1102 426',t+.57,'#73a5a4',8);
      for(const [i,x] of [1110,1196,1284].entries()){
        const phase=mod(t-i*.12);
        const k=ease(phase/.15)*ease((.72-phase)/.19);
        soft(x,355,67,'#ffe3a2',.52*k);
        dot(x,349,14,green,k);
        check(x,349,11,ease((phase-.09)/.15)*k,ivory);
      }
      ring(1291,565,40,mod(t-.5),red);
      blink(1325,530,t-.43,19);return;
    }
  }
  return function draw(t){
    ctx.save();ctx.setTransform(width/W,0,0,height/H,0,0);ctx.drawImage(img,0,0,W,H);scene(t);ctx.restore();
  }
};
