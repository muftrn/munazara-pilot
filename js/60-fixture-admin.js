// --- ENTEGRE FIKSTUR / TURNUVA YONETIM MODULU ---
    // ProgramOlusturma.html uygulamasi izolasyon icin iframe srcdoc icinde calisir.
    // Bu sayede kendi CSS/JS/localStorage anahtarlari ana puanlama arayuzuyle cakisma yapmaz.


    function renderTurnuva() {
        dinleyicileriTemizle();
        document.getElementById('app').innerHTML = `
            <main class="fixture-shell">
                <header class="fixture-toolbar no-print">
                    <div class="fixture-toolbar-title">
                        <strong>Fikstür ve Öğretmen Görevlendirmeleri</strong>
                        <span>Maç ve görev dağılımı korunur · Sonuçlar Firebase üzerinden güncellenir.</span>
                    </div>
                    <nav class="fixture-toolbar-actions" aria-label="Fikstür araçları">
                        <button class="btn" style="background:#1d4ed8;border-color:#3b82f6;" onclick="turnuvaFiksturTamEkran()">⛶ Tam ekran</button>
                        <button class="btn" onclick="anaMenu()">← Ana menü</button>
                    </nav>
                </header>
                <iframe id="turnuvaFiksturFrame" title="Iğdır MEM Münazara Fikstür Yönetimi" allow="clipboard-read; clipboard-write" style="width:100%;height:85vh;min-height:720px;border:1px solid var(--border-color);border-radius:12px;background:#090d16;display:block;"></iframe>
            </main>`;
        const frame = document.getElementById('turnuvaFiksturFrame');
        if (frame) frame.srcdoc = base64Utf8Coz(TURNUVA_FIKSTUR_B64);
    }

    function turnuvaFiksturTamEkran() {
        const frame = document.getElementById('turnuvaFiksturFrame');
        if (!frame) return;
        if (frame.requestFullscreen) frame.requestFullscreen();
        else if (frame.webkitRequestFullscreen) frame.webkitRequestFullscreen();
    }

    // Kesinleşmiş sonuç tüm bağlı jüri cihazlarında birer kez görünür.
    // Tek kaynak, mevcut Firebase maç kaydı. Bir cihaz aynı kapanışı ikinci kez görmez.
    const SONUC_GORULDU_KEY='munazaraSonucDuyuruGorulduV1';
    const sonucDuyuruKuyrugu=[];
    let sonucDuyuruAcik=false;
    function sonucDuyuruKapat(){
        document.getElementById('ortakSonucDuyuru')?.remove();
        sonucDuyuruAcik=false;
        if(sonucDuyuruKuyrugu.length)sonucDuyuruGoster();
    }
    function sonucDuyuruGoster(){
        if(sonucDuyuruAcik || !sonucDuyuruKuyrugu.length)return;
        if(!juriOturumuGetir())return; // Yönetici ekranlarını kesintiye uğratma.
        const x=sonucDuyuruKuyrugu.shift();
        sonucDuyuruAcik=true;
        const host=document.createElement('div');host.id='ortakSonucDuyuru';
        host.className='sure-modal-bg';host.setAttribute('role','dialog');host.setAttribute('aria-modal','true');
        host.innerHTML=`<div class="sure-modal-card" style="max-width:570px;text-align:center;border:2px solid #10b981">
            <div style="color:#34d399;font-size:12px;font-weight:bold">🏆 RESMÎ MAÇ SONUCU</div>
            <h2 style="font-size:21px;margin-top:12px">${htmlEscape(x.etiket)}</h2>
            <div style="font-size:23px;color:#facc15;font-weight:800;line-height:1.5">${htmlEscape(x.kazanan||'Her iki okul elendi')}</div>
            ${x.puanHuk!=null&&x.puanMuh!=null?`<p>${htmlEscape(x.hukOkul)}: <b>${x.puanHuk}</b> — ${htmlEscape(x.muhOkul)}: <b>${x.puanMuh}</b></p>`:''}
            <p class="sure-hint">Maç kesinleşti. Bu bildirim aynı jüri cihazında yalnız bir kez gösterilir.</p>
            <button class="btn" style="background:#0f766e" onclick="sonucDuyuruKapat()">✓ Sonucu Gördüm</button></div>`;
        document.body.appendChild(host);
    }
    function sonucDuyuruKaydet(seen,kat,macId,stamp,result){
        const key=`${kat}|${macId}|${stamp}`;
        if(seen[key])return false;
        const already=Object.keys(seen).some(x=>{
            const parts=x.split('|');
            return parts[0]===kat && parts[1]===String(macId) && Math.abs(Number(parts[2])-stamp)<=30000;
        });
        seen[key]=true;
        if(!already && Date.now()-stamp<60*60*1000 && Date.now()>=stamp-60000)
            sonucDuyuruKuyrugu.push(result);
        return true;
    }
    function sonucDuyurulariniDinle(){
        for(const kat of ['ORTAOKUL','LİSE']){
            db.ref(`maclar/${kat}`).on('value',snap=>{
                let seen={};try{seen=JSON.parse(localStorage.getItem(SONUC_GORULDU_KEY)||'{}')||{};}catch(_){}
                const now=Date.now();let degisti=false;
                snap.forEach(c=>{
                    const m=c.val();const s=m?.sonuc;
                    if(m?.durum!=='kapali'||!s||(!s.kazanan&&s.yontem!=='cift_eleme'))return;
                    const stamp=Number(m.closedAt||s.createdAt||0);
                    if(!stamp)return;
                    if(sonucDuyuruKaydet(seen,kat,c.key,stamp,{
                        etiket:m.etiket||macEtiketi(m.hukOkul,m.muhOkul),
                        kazanan:s.kazanan,puanHuk:s.puanHuk,puanMuh:s.puanMuh,
                        hukOkul:m.hukOkul,muhOkul:m.muhOkul}))degisti=true;
                });
                if(degisti)localStorage.setItem(SONUC_GORULDU_KEY,JSON.stringify(seen));
                sonucDuyuruGoster();
            },e=>console.warn('Jüri sonuç duyurusu:',e));
        }
        // Ayrıca resmî fikstürden kesinleşen fakat operasyon kaydı açık kalan
        // tarihî maçlar: yeni sonuçlar jüri ekranına yine yalnız bir kez gelir.
        db.ref('fikstur/tekSalon_2026_2027/finalizedMatches').on('value',snap=>{
            let seen={};try{seen=JSON.parse(localStorage.getItem(SONUC_GORULDU_KEY)||'{}')||{};}catch(_){}
            let degisti=false;
            snap.forEach(c=>{
                const v=c.val();if(!v||(!v.kazanan&&v.yontem!=='cift_eleme'))return;
                const kat=v.kategori||secimler.kategori;
                const stamp=Number(v.closedAt||v.createdAt||0);
                if(!stamp)return;
                const macId=v.macId||('resmi_'+c.key);
                if(sonucDuyuruKaydet(seen,kat,macId,stamp,{
                    etiket:`#${c.key} · Resmî fikstür sonucu`,kazanan:v.kazanan,
                    puanHuk:v.puanHuk,puanMuh:v.puanMuh,
                    hukOkul:'Hükümet',muhOkul:'Muhalefet'}))degisti=true;
            });
            if(degisti)localStorage.setItem(SONUC_GORULDU_KEY,JSON.stringify(seen));
            sonucDuyuruGoster();
        },e=>console.warn('Resmî fikstür sonucu duyurusu:',e));
    }
    function ekranGeriDon(){
        if(document.getElementById('ortakSonucDuyuru'))return sonucDuyuruKapat();
        if(document.getElementById('yoneticiManuelSonucHost'))return yoneticiManuelPencereKapat();
        if(document.querySelector('.sure-modal-bg'))return sureModalKapat();
        const app=document.getElementById('app');if(!app)return;
        if(document.getElementById('ortakKonusmaSayaci'))return renderPuanlamaSecim();
        if(document.getElementById('aktifMac'))return anaMenu();
        if(document.getElementById('sureHizliMacSec'))return window.sureEkraniGirisKaynak==='yonetici'?renderYoneticiCanliPanel():renderPuanlamaSecim();
        if(document.getElementById('liveMatches')||document.getElementById('gunFiltre')||
           document.getElementById('ogrenciListesi')||document.getElementById('turnuvaFiksturFrame')||
           app.querySelector('.fixture-shell'))return renderYoneticiMenu();
        const title=(app.querySelector('h1,h2')?.textContent||'').toLocaleLowerCase('tr-TR');
        if(title.includes('yönetici modülü'))return anaMenu();
        if(title.includes('ana ')||title.includes('münazara yönetim sistemi'))return anaMenu();
        if(adminYetkiliMi())return renderYoneticiMenu();
        return anaMenu();
    }
    function ustGezinmeyiGuncelle(){
        const app=document.getElementById('app');if(!app)return;
        let nav=document.getElementById('ustGezinme');
        if(!nav){
            nav=document.createElement('nav');nav.id='ustGezinme';nav.className='global-nav no-print';
            nav.setAttribute('aria-label','Ekran gezinme');
            nav.innerHTML='<button type="button" onclick="ekranGeriDon()" title="Geri dön (Backspace)">← Geri</button><button type="button" onclick="anaMenu()" title="Ana menüye git">⌂ Ana Menü</button>';
            document.body.appendChild(nav);
        }
        let bell=nav.querySelector('#adminGlobalNotificationButton');
        if(typeof adminYetkiliMi==='function'&&adminYetkiliMi()){
            if(!bell){
                bell=document.createElement('button');bell.id='adminGlobalNotificationButton';
                bell.type='button';bell.className='admin-global-notification';
                bell.onclick=()=>bildirimMerkeziniAc();
                bell.title='Puan gönderim bildirimleri ve bekleyen kayıtlar';
                nav.insertBefore(bell,nav.firstChild);
            }
            const unread=typeof adminPuanBildirimOkunmamisSayisi==='function'?adminPuanBildirimOkunmamisSayisi():0;
            const badge=unread;
            bell.innerHTML='🔔 Bildirimler'+(badge?'<span class="admin-notification-count">'+badge+'</span>':'');
        }else if(bell)bell.remove();
        const anasayfa=!!app.querySelector('main.home-shell:not(.admin-menu-shell) .home-head');
        nav.style.display=anasayfa?'none':'flex';
    }
    document.addEventListener('keydown',event=>{
        if(event.key!=='Backspace'||event.repeat||event.altKey||event.ctrlKey||event.metaKey)return;
        const target=event.target;
        if(target?.isContentEditable||['INPUT','TEXTAREA','SELECT'].includes(target?.tagName))return;
        event.preventDefault();ekranGeriDon();
    });
    
