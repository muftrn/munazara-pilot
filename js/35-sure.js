// --- KONUŞMA SÜRELERİ MODÜLÜ ---
    function sureyiMetneDonustur(saniye) {
        if (!Number.isFinite(Number(saniye)) || saniye === null || saniye === undefined) return '—';
        const n=Math.max(0,Math.floor(Number(saniye)));
        return `${String(Math.floor(n/60)).padStart(2,'0')}:${String(n%60).padStart(2,'0')}`;
    }

    function sureMetniniCoz(metin) {
        const s=String(metin || '').trim();
        if (!/^\d{1,3}:[0-5]\d$/.test(s)) return null;
        const [dakika,saniye]=s.split(':').map(Number);
        const toplam=dakika*60+saniye;
        return Number.isSafeInteger(toplam) && toplam>0 && toplam<=359999 ? toplam : null;
    }

    // V3.12 - Ana sayfadan tek adımda öğrenci sürelerine erişim.
    // Fikstür + varsa canlı maçlar okunur; maçı seçince öğrenciler doğru takıma bağlanır.
    let sureHizliMaclar=new Map();
    let sureHizliEkranSurumu=0;
    async function renderSureAnaEkran(){
        window.sureEkraniGirisKaynak=adminYetkiliMi()&&!document.getElementById('sureHizliMacSec')&&
            (document.getElementById('liveMatches')||document.getElementById('yonetici-menu'))?'yonetici':'juri';
        // Jüri ve süre görevlileri yönetici şifresi olmadan kendi süre ekranına girebilir.
        dinleyicileriTemizle();
        const id=++sureHizliEkranSurumu, kategori=secimler.kategori;
        document.getElementById('app').innerHTML=`<div class="card" style="max-width:960px">
            <h2>⏱ Öğrenci Süreleri — Hızlı Giriş</h2>
            <div class="puanlama-bilgi">Maçın iki takımına ait öğrenciler <b>otomatik eşleştirilir.</b> Her öğrenci için sayacı başlatıp durdurabilir ya da süreyi dakika:saniye biçiminde girebilirsiniz. Kaydet düğmesi yalnızca seçilen maçın öğrenci sürelerini günceller; jüri puanlarını değiştirmez.</div>
            <div class="btn-grid" style="grid-template-columns:1fr 1fr">
                <button class="btn kat-btn ${kategori==='ORTAOKUL'?'btn-active':''}" onclick="katSec(this,'ORTAOKUL','sure')">ORTAOKUL</button>
                <button class="btn kat-btn ${kategori==='LİSE'?'btn-active':''}" onclick="katSec(this,'LİSE','sure')">LİSE</button>
            </div>
            <label class="puanlama-etiket" for="sureHizliMacSec">Maç seçin</label>
            <select id="sureHizliMacSec" onchange="sureHizliSecimiGuncelle()"><option value="">Fikstür yükleniyor…</option></select>
            <div class="sure-hint" id="sureHizliBilgi">Sadece gerçek iki takımlı maçlar listelenir. Kapanmış maçlara da geriye dönük süre belgesi eklenebilir; resmî sonuç değişmez.</div>
            <button id="sureHizliAcBtn" class="btn" style="background:#0369a1" onclick="sureHizliAc()" disabled>⏱ Seçili Maçın Öğrenci Sürelerini Aç</button>
            <button class="btn" onclick="renderSureAnaEkran()">↻ Maçları Yenile</button>
            <button class="btn" style="background:#475569" onclick="anaMenu()">← Ana Menü</button>
            <div id="sureModalHost" class="no-print"></div>
        </div>`;
        try {
            const [mSnap,fixture]=await Promise.all([
                db.ref('maclar/'+kategori).once('value'),
                puanlamaFiksturMaclariniOku().catch(()=>[])
            ]);
            if(id!==sureHizliEkranSurumu || !document.getElementById('sureHizliMacSec'))return;
            const fromDB={};mSnap.forEach(c=>{fromDB[c.key]=c.val();});
            const matches=new Map();
            for(const f of fixture){
                if(f.cat!==(kategori==='LİSE'?'lise':'ortaokul') || !puanlamaGecerliFiksturMaci(f))continue;
                const mid=macKimligiOlustur(kategori,f.team1,f.team2);
                matches.set(mid,{...puanlamaFiksturMacKaydi(f),...(fromDB[mid]||{}),id:mid});
            }
            for(const [mid,m] of Object.entries(fromDB)){
                if(!m?.hukOkul||!m?.muhOkul||matches.has(mid))continue;
                matches.set(mid,{...m,id:mid});
            }
            sureHizliMaclar=matches;
            yoneticiFiksturMaclari=[...matches.values()];
            const arr=[...matches.values()].filter(m=>m.hukOkul&&m.muhOkul && !m.isPending && !['boş','bay'].includes(fiksturIstisnaNorm(m.hukOkul)) && !['boş','bay'].includes(fiksturIstisnaNorm(m.muhOkul)))
                .sort((a,b)=>(Number(a.fiksturNo)||9999)-(Number(b.fiksturNo)||9999));
            const sel=document.getElementById('sureHizliMacSec');
            sel.innerHTML='<option value="">Bir maç seçiniz</option>'+arr.map(m=>`<option value="${htmlEscape(m.id)}">${m.fiksturNo?'#'+m.fiksturNo+' · ':''}${htmlEscape(m.hukOkul)} — ${htmlEscape(m.muhOkul)}${m.durum==='kapali'?' [KAPALI]':m.durum==='iptal'?' [İPTAL]':''}</option>`).join('');
            const note=document.getElementById('sureHizliBilgi');
            if(note)note.textContent=`${arr.length} maç listelendi. Maçı seçip süre ekranını açın. Eksik veya belirsiz öğrenci listesinde seçim onayı istenir.`;
        }catch(err){const note=document.getElementById('sureHizliBilgi');if(note)note.textContent='Maçlar yüklenemedi: '+String(err?.message||err);}
    }
    function sureHizliSecimiGuncelle(){
        const mid=document.getElementById('sureHizliMacSec')?.value||'';
        const m=sureHizliMaclar.get(mid);
        const btn=document.getElementById('sureHizliAcBtn');if(btn)btn.disabled=!m||m.durum==='iptal'||(m.durum==='kapali'&&!sureKapanmisMacKaydiIzni(m));
        const info=document.getElementById('sureHizliBilgi');
        if(info && m)info.textContent=m.durum==='kapali'
            ? (sureKapanmisMacKaydiIzni(m)?'Maç kesinleşmiş: süreleri tutanak için ekleyebilir/düzeltebilirsiniz; galip değişmeyecek.':'Maç iptal/sonuçsuz olduğundan süre girişi kapalı.')
            :'Seçilen maç: '+m.hukOkul+' / '+m.muhOkul+'. Öğrenciler Firebase kadrolarından otomatik getirilecek.';
    }
    async function sureHizliAc(){
        const mid=document.getElementById('sureHizliMacSec')?.value||'';
        const m=sureHizliMaclar.get(mid);
        if(!m)return alert('Önce bir maç seçin.');
        if(m.durum==='iptal'||(m.durum==='kapali'&&!sureKapanmisMacKaydiIzni(m)))return alert('Bu maçın süre kaydına izin verilmiyor.');
        await sureModalAc(secimler.kategori,mid);
    }
    let aktifSureModal=null;
    let sureTickTimer=null;
    let sureTiklayanTaraf=null;
    let sureBaslangicAni=0;
    let sureTabanSaniye=0;

    function sureAlaniniCoz(text) {
        return String(text).trim()==='00:00'?0:sureMetniniCoz(text);
    }
    function sureAktifSayaciDurdur() {
        if(!sureTiklayanTaraf)return;
        const saniye=sureTabanSaniye+Math.floor((performance.now()-sureBaslangicAni)/1000);
        const input=document.getElementById(`sureTakim${sureTiklayanTaraf}`);
        if(input)input.value=sureyiMetneDonustur(saniye);
        sureTiklayanTaraf=null;
        if(sureTickTimer)clearInterval(sureTickTimer);
        sureTickTimer=null;
        document.querySelectorAll('.sure-sayac-btn').forEach(el=>el.textContent='▶ Başlat');
        sureTakimToplamlariniGuncelle();
    }
    function sureTakimToplamlariniGuncelle() {
        if(!aktifSureModal)return;
        for(const taraf of ['huk','muh']){
            const adlar=aktifSureModal.ogrenciler[taraf]||[];
            let toplam=0,hatali=0;
            adlar.forEach((_,i)=>{
                const t=sureAlaniniCoz(document.getElementById(`sureTakim${taraf}_${i}`)?.value||'');
                if(t===null)hatali++;
                else toplam+=t;
            });
            const lbl=document.getElementById(`sureToplam_${taraf}`);
            if(lbl)lbl.textContent=hatali?'Geçersiz süre':sureyiMetneDonustur(toplam);
        }
    }
    function sureSayaçGuncelle() {
        if(!sureTiklayanTaraf)return;
        const saniye=sureTabanSaniye+Math.floor((performance.now()-sureBaslangicAni)/1000);
        const input=document.getElementById(`sureTakim${sureTiklayanTaraf}`);
        if(input)input.value=sureyiMetneDonustur(saniye);
        sureTakimToplamlariniGuncelle();
    }
    function sureSayaciniDegistir(anahtar) {
        if(!aktifSureModal)return;
        if(sureTiklayanTaraf===anahtar)return sureAktifSayaciDurdur();
        if(sureTiklayanTaraf)return alert('Önce çalışan diğer öğrenci sayacını durdurun.');
        const input=document.getElementById(`sureTakim${anahtar}`);
        const eski=sureAlaniniCoz(input?.value||'');
        if(eski===null)return alert('Süre biçimi dakika:saniye (örnek 02:35) olmalı.');
        sureTabanSaniye=eski;
        sureBaslangicAni=performance.now();
        sureTiklayanTaraf=anahtar;
        const btn=document.getElementById(`sureBaslat${anahtar}`);
        if(btn)btn.textContent='⏸ Duraklat';
        sureTickTimer=setInterval(sureSayaçGuncelle,300);
    }
    function sureModalKapat() {
        sureAktifSayaciDurdur();
        aktifSureModal=null;
        sureKurtarmaBaglam=null;
        const host=document.getElementById('sureModalHost');
        if(host)host.innerHTML='';
    }
    let sureKurtarmaBaglam=null;
    function surePuandanOgrenciListesi(snapshot,macId) {
        const sonuc={huk:[],muh:[]}, seen={huk:new Set(),muh:new Set()};
        if(!snapshot)return sonuc;
        snapshot.forEach(c=>{
            const v=c.val(), sec=v?.secim||{};
            if(!v||kayitMacId(v)!==macId)return;
            const taraf=sec.taraf==='HÜKÜMET'?'huk':sec.taraf==='MUHALEFET'?'muh':'';
            if(!taraf)return;
            const tam=puanMetniNormalize(sec.ogr);
            const ad=tam.replace(/\s*\((?:[1-9]\d*\.\s*Konuşmacı|Grup Sözcüsü)\)\s*$/iu,'').trim();
            const key=skorEslesmeAnahtari(ad);
            if(!key||seen[taraf].has(key))return;
            seen[taraf].add(key);
            const n=Number(tam.match(/\((\d+)\.\s*Konuşmacı\)/iu)?.[1]||999);
            sonuc[taraf].push({ad,sira:n});
        });
        for(const taraf of ['huk','muh'])sonuc[taraf].sort((a,b)=>a.sira-b.sira||a.ad.localeCompare(b.ad,'tr'));
        return {huk:sonuc.huk.map(x=>x.ad),muh:sonuc.muh.map(x=>x.ad)};
    }
    function sureKurtarmaBaslat(baglam){
        sureKurtarmaBaglam=baglam;
        const {kategori,mac,okullar,puandan}=baglam;
        const keys=Object.keys(okullar).filter(k=>okullar[k]?.length).sort((a,b)=>a.localeCompare(b,'tr'));
        const defaultKaynak={};
        for(const taraf of ['huk','muh']){
            const okul=taraf==='huk'?mac.hukOkul:mac.muhOkul;
            const kaynak=mac.ogrenciKaynaklari?.[taraf]||okulEslemesiBul(kategori,okul,okullar)||okul;
            const iki=keys.filter(k=>guvenliOkulAnahtari(k)===guvenliOkulAnahtari(kaynak));
            const dogrudan=keys.filter(k=>guvenliOkulAnahtari(k)===guvenliOkulAnahtari(okul));
            defaultKaynak[taraf]=iki.length===1?iki[0]:dogrudan.length===1?dogrudan[0]:'';
        }
        const kapsiyor=(taraf,kaynak)=>{
            const roster=okullar[kaynak]||[];
            const keys=new Set(roster.map(skorEslesmeAnahtari));
            return roster.length>0 && (puandan[taraf]||[]).every(ad=>keys.has(skorEslesmeAnahtari(ad)));
        };
        for(const taraf of ['huk','muh']){
            const okul=taraf==='huk'?mac.hukOkul:mac.muhOkul;
            const adayTam=keys.filter(k=>guvenliOkulAnahtari(k)===guvenliOkulAnahtari(okul));
            const tam=adayTam.length===1?adayTam[0]:'';
            const kalici=okulEslemesiBul(kategori,okul,okullar);
            if(kalici && kapsiyor(taraf,kalici)) defaultKaynak[taraf]=kalici;
            else if(tam && kapsiyor(taraf,tam)) defaultKaynak[taraf]=tam;
            else if(defaultKaynak[taraf] && !kapsiyor(taraf,defaultKaynak[taraf])) defaultKaynak[taraf]='';
            if(!defaultKaynak[taraf] && (puandan[taraf]||[]).length){
                const adaylar=keys.filter(k=>kapsiyor(taraf,k));
                if(adaylar.length===1) defaultKaynak[taraf]=adaylar[0];
            }
        }
        if(defaultKaynak.huk&&defaultKaynak.muh && defaultKaynak.huk!==defaultKaynak.muh){
            const takimListeleri={};
            for(const taraf of ['huk','muh']){
                const roster=okullar[defaultKaynak[taraf]]||[];
                const scored=puandan[taraf]||[];
                if(scored.length===3){
                    takimListeleri[taraf]=scored.map(ad=>roster.find(x=>skorEslesmeAnahtari(x)===skorEslesmeAnahtari(ad))).filter(Boolean);
                    if(takimListeleri[taraf].length!==3)takimListeleri[taraf]=roster;
                }else takimListeleri[taraf]=roster;
            }
            sureSureFormuGoster(baglam,takimListeleri,defaultKaynak);
            return;
        }
        const secici=taraf=>{
            const okul=taraf==='huk'?mac.hukOkul:mac.muhOkul;
            const value=defaultKaynak[taraf];
            const opts=keys.map(key=>`<option value="${htmlEscape(key)}" ${value===key?'selected':''}>${htmlEscape(key)} — ${okullar[key].length} öğrenci</option>`).join('');
            const scor=puandan[taraf]?.length||0;
            return `<div class="sure-team"><strong>${htmlEscape(okul)} (${taraf==='huk'?'Hükümet':'Muhalefet'})</strong>
                <p class="sure-hint">${value?'Kayıtlı öğrenci listesi bulundu.':'Fikstürdeki adla eşleşen liste yok.'} Aşağıdan gerçekte yarışan okulun öğrenci listesini seçin.</p>
                <select id="sureKurtarma_${taraf}" aria-label="${htmlEscape(okul)} öğrenci kaynağı" onchange="sureKurtarmaOnizle()">
                <option value="">Öğrenci listesi seçin</option>${opts}
                ${scor?`<option value="__PUAN__">⭐ Bu maçta jüri puanı girilmiş ${scor} öğrenci</option>`:''}
                </select><div id="sureKurtarmaListe_${taraf}" class="sure-hint"></div></div>`;
        };
        const host=document.getElementById('sureModalHost');if(!host)return;
        host.innerHTML=`<div class="sure-modal-bg" role="dialog" aria-modal="true" aria-label="Öğrenci listesi kurtarma"><div class="sure-modal-card" style="width:min(950px,98vw)">
            <h2>⏱ Öğrenci Listesi Bulunamadı — Güvenli Süre Kurtarma</h2>
            <div class="puanlama-bilgi hata">Bu hata öğrencilerin silindiği anlamına gelmez. Resmî fikstürdeki okul adı ile Firebase'deki öğrenci listesinin adı farklı olabilir. Kategori: <b>${htmlEscape(kategori)}</b>.</div>
            <p class="sure-hint">Yalnızca yarışmış iki okulun <b>gerçek öğrenci listesini</b> seçin; seçeneklerin altındaki isimleri kontrol edin. İlgili okul kayıtları görünmüyorsa aynı maça kaydedilmiş jüri puanlarından öğrencileri seçebilirsiniz. Bu, puanları ve maç eşleşmesini değiştirmez.</p>
            <div class="sure-student-grid">${secici('huk')}${secici('muh')}</div>
            <button class="btn" style="background:#0369a1" onclick="sureKurtarmayiUygula()">✓ Öğrenci Listelerini Doğrula ve Süreyi Aç</button>
            <button class="btn" onclick="sureModalKapat()">Kapat (Verileri Değiştirme)</button>
        </div></div>`;
        sureKurtarmaOnizle();
    }
    function sureKurtarmaOnizle(){
        if(!sureKurtarmaBaglam)return;
        for(const taraf of ['huk','muh']){
            const key=document.getElementById('sureKurtarma_'+taraf)?.value||'';
            const el=document.getElementById('sureKurtarmaListe_'+taraf);if(!el)continue;
            const arr=key==='__PUAN__'?sureKurtarmaBaglam.puandan[taraf]:(sureKurtarmaBaglam.okullar[key]||[]);
            el.textContent=arr.length?arr.map((a,i)=>`${i+1}. ${a}`).join(' · '):'Henüz bir liste seçilmedi.';
        }
    }
    function sureKurtarmayiUygula(){
        const b=sureKurtarmaBaglam;if(!b)return alert('Süre ekranını yeniden açın.');
        const kaynaklar={huk:document.getElementById('sureKurtarma_huk')?.value||'',muh:document.getElementById('sureKurtarma_muh')?.value||''};
        if(!kaynaklar.huk||!kaynaklar.muh)return alert('Her iki okulun gerçek öğrenci listesini seçmelisiniz.');
        if(kaynaklar.huk===kaynaklar.muh&&kaynaklar.huk!=='__PUAN__')return alert('İki okul aynı öğrenci listesine bağlanamaz.');
        const ogrenciler={};
        for(const taraf of ['huk','muh']){
            ogrenciler[taraf]=kaynaklar[taraf]==='__PUAN__'?b.puandan[taraf]:(b.okullar[kaynaklar[taraf]]||[]);
            if(!ogrenciler[taraf].length)return alert('Seçilen kaynakta öğrenci bulunamadı.');
            const keys=new Set(ogrenciler[taraf].map(skorEslesmeAnahtari));
            const eksik=(b.puandan[taraf]||[]).filter(ad=>!keys.has(skorEslesmeAnahtari(ad)));
            if(eksik.length)return alert(`${taraf==='huk'?b.mac.hukOkul:b.mac.muhOkul} için seçilen liste, bu maçta jüri puanı bulunan şu öğrencileri içermiyor: ${eksik.join(', ')}. Doğru listeyi seçin veya 'Bu maçta jüri puanı girilmiş öğrenciler' seçeneğini kullanın.`);
            if(new Set(ogrenciler[taraf].map(skorEslesmeAnahtari)).size!==ogrenciler[taraf].length)
                return alert('Seçilen listede mükerrer öğrenci adları var. Kaydı kontrol edin.');
        }
        if(!confirm(`Süre kaydında kullanılacak gerçek öğrencileri onaylıyor musunuz?\n${b.mac.hukOkul}: ${ogrenciler.huk.join(', ')}\n${b.mac.muhOkul}: ${ogrenciler.muh.join(', ')}\n\nJüri puanları, fikstür ve okul kayıtları değiştirilmeyecek.`))return;
        sureSureFormuGoster(b,ogrenciler,kaynaklar);
    }
    function otomatikSureleriDerle(m){
        const list={huk:new Map(),muh:new Map()};
        for(const v of Object.values(m?.konusmaSayaclari||{})){
            if(!v?.ogrenci)continue;
            const sure=ortakSureKalan(v);
            if(!['konusma_bitti','sure_doldu'].includes(v.bitisNedeni)||!sure?.bitti)continue;
            let taraf=v.taraf==='HÜKÜMET'?'huk':v.taraf==='MUHALEFET'?'muh':'';
            if(!taraf){
                const okulKey=guvenliOkulAnahtari(v.okul);
                if(okulKey===guvenliOkulAnahtari(m.hukOkul))taraf='huk';
                else if(okulKey===guvenliOkulAnahtari(m.muhOkul))taraf='muh';
            }
            if(!taraf)continue;
            const key=skorEslesmeAnahtari(v.ogrenci);
            if(!list[taraf].has(key))list[taraf].set(key,{ad:v.ogrenci,saniye:Math.max(1,sure.gecen)});
        }
        const ogrenciler={huk:[],muh:[]},toplam={huk:0,muh:0};
        for(const taraf of ['huk','muh']){
            ogrenciler[taraf]=[...list[taraf].values()].map(x=>({ad:x.ad,saniye:x.saniye}));
            toplam[taraf]=ogrenciler[taraf].reduce((n,x)=>n+x.saniye,0);
        }
        const tamamlandi=ogrenciler.huk.length===3&&ogrenciler.muh.length===3&&toplam.huk>0&&toplam.muh>0;
        return {ogrenciler,toplam,sayi:ogrenciler.huk.length+ogrenciler.muh.length,tamamlandi};
    }
    const sureEsitlemeDevam=new Set();
    async function otomatikSureleriKaydet(kategori,macId){
        const key=kategori+'|'+macId;
        if(sureEsitlemeDevam.has(key)||!firebaseBagli||!navigator.onLine)return;
        sureEsitlemeDevam.add(key);
        try{
            const result=await db.ref(`maclar/${kategori}/${macId}`).transaction(cur=>{
                if(!cur)return;
                const o=otomatikSureleriDerle(cur);
                if(!o.tamamlandi||cur.sureEsitlik?.kaynak==='manuel' ||
                    (cur.sureEsitlik?.ogrenciler && cur.sureEsitlik?.kaynak!=='otomatik'))return;
                const eski=cur.sureEsitlik||{};
                const ayni=JSON.stringify(eski.ogrenciler||{})===JSON.stringify(o.ogrenciler)
                    && eski.hukSaniye===o.toplam.huk && eski.muhSaniye===o.toplam.muh;
                if(ayni)return;
                cur.sureEsitlik={...eski,kaynak:'otomatik',hukOkul:cur.hukOkul,muhOkul:cur.muhOkul,
                    hukSaniye:o.toplam.huk,muhSaniye:o.toplam.muh,ogrenciler:o.ogrenciler,
                    updatedAt:Date.now()};
                return cur;
            },undefined,false);
            if(result.committed&&result.snapshot.val()?.sureEsitlik)
                await macSureYedeginiKaydet(kategori,macId,result.snapshot.val().sureEsitlik,'otomatik_sure_hesaplama');
        }catch(e){console.warn('Otomatik konuşma süresi toplama:',e);}
        finally{sureEsitlemeDevam.delete(key);}
    }
    function sureKapanmisMacKaydiIzni(m){
        return !!m && m.durum==='kapali' && !!m.sonuc &&
            (!!m.sonuc.kazanan || m.sonuc.yontem==='cift_eleme');
    }
    function sureSureFormuGoster(baglam,ogrenciler,kaynaklar){
        const {kategori,macId,mac:m}=baglam;
            const saltOkunur=m.durum==='kapali' && !adminYetkiliMi();
            ogrenciler={
                huk:baglam.puandan?.huk?.length===3?baglam.puandan.huk:ogrenciler.huk,
                muh:baglam.puandan?.muh?.length===3?baglam.puandan.muh:ogrenciler.muh
            };
            aktifSureModal={kategori,macId,mac:m,ogrenciler,kaynaklar,
                okullar:baglam.okullar||{},puandan:baglam.puandan||{huk:[],muh:[]},
                oncekiGuncelleme:m.sureEsitlik?.updatedAt||0};
            const host=document.getElementById('sureModalHost');
            if(!host)return;
            const panel=(taraf,okul)=>{
                const eski=m.sureEsitlik?.ogrenciler?.[taraf]||[];
                return `<div class="sure-team"><strong>${htmlEscape(okul)} (${taraf==='huk'?'Hükümet':'Muhalefet'})</strong>
                    ${ogrenciler[taraf].map((ad,i)=>{
                        const v=eski.find(x=>skorEslesmeAnahtari(x.ad)===skorEslesmeAnahtari(ad));
                        const otomatik=m.konusmaSayaclari?.[ortakSureKimligi(okul,ad)] ||
                            Object.values(m.konusmaSayaclari||{}).find(x=>
                                skorEslesmeAnahtari(x?.ogrenci)===skorEslesmeAnahtari(ad) &&
                                (x.taraf===(taraf==='huk'?'HÜKÜMET':'MUHALEFET') || skorEslesmeAnahtari(x.okul)===skorEslesmeAnahtari(okul)));
                        const otomatikSure=ortakSureKalan(otomatik);
                        const sureTamamlandi=['konusma_bitti','sure_doldu'].includes(otomatik?.bitisNedeni)&&!!otomatikSure?.bitti;
                        const otomatikKayitGecerli=m.sureEsitlik?.kaynak!=='otomatik'||sureTamamlandi;
                        const value=v&&Number.isInteger(v.saniye)&&otomatikKayitGecerli
                            ?v.saniye:(sureTamamlandi?otomatikSure.gecen:0);
                        const id=taraf+'_'+i;
                        const ustSinir=otomatik?.tahmini&&Number.isInteger(Number(otomatik.sureSaniye))
                            ?` <small style="color:#facc15">(TAHMİNİ: ${sureyiMetneDonustur(Number(otomatik.sureSaniye))} — ${htmlEscape(otomatik.tahmini.yontem||'')})</small>`
                            :otomatik?.bitisNedeni==='sonraki_konusmaci_basladi'&&Number.isInteger(Number(otomatik.sureSaniye))
                            ?` <small style="color:#facc15">(sistem: en fazla ${sureyiMetneDonustur(Number(otomatik.sureSaniye))} — sonraki konuşmacı başlayana kadar)</small>`:'';
                        return `<div class="sure-student-row"><span class="sure-student-name">${i+1}. ${htmlEscape(ad)}${ustSinir}</span>
                            <input id="sureTakim${id}" value="${sureyiMetneDonustur(value)}" inputmode="numeric" aria-label="${htmlEscape(ad)} konuşma süresi" oninput="sureTakimToplamlariniGuncelle()" ${saltOkunur?'disabled':''}>
                            <button class="btn sure-sayac-btn" id="sureBaslat${id}" onclick="sureSayaciniDegistir('${id}')" ${saltOkunur?'disabled':''}>▶ Başlat</button></div>`;
                    }).join('')}
                    <div class="sure-hint"><b>Okul toplamı: <span id="sureToplam_${taraf}">00:00</span></b></div></div>`;
            };
            host.innerHTML=`<div class="sure-modal-bg" role="dialog" aria-modal="true" aria-label="Öğrenci bazlı süre kaydı"><div class="sure-modal-card" style="width:min(950px,98vw)">
                <h2>⏱ Öğrenci Bazlı Konuşma Süreleri</h2>
                ${kaynaklar.huk!==m.hukOkul||kaynaklar.muh!==m.muhOkul?`<div class="puanlama-bilgi">Öğrenci listesi kaynakları: ${htmlEscape(m.hukOkul)} → ${htmlEscape(kaynaklar.huk==='__PUAN__'?'Kaydedilmiş jüri puanları':kaynaklar.huk)} · ${htmlEscape(m.muhOkul)} → ${htmlEscape(kaynaklar.muh==='__PUAN__'?'Kaydedilmiş jüri puanları':kaynaklar.muh)}. <b>Bu süre kaydı puanları veya fikstürü değiştirmez.</b></div>`:''}
                ${m.durum==='kapali'?`<div class="puanlama-bilgi">Bu maç kesinleşmiş: ${saltOkunur?'Jüri cihazında yalnız görüntülenir. Geriye dönük düzeltme için Yönetici Modülüne girin.':'süreler geriye dönük tutanak için eklenebilir/düzeltilebilir.'} <b>Galip, puanlar ve resmî fikstür değişmez.</b> Düzeltmeler ayrıca arşivlenir.</div>`:''}
                <p class="sure-hint">Yalnızca jüri <b>“Konuşma bitti — süreyi kaydet”</b> düğmesiyle açıkça tamamladığı sayaçlar otomatik konuşma süresine aktarılır. 6 dakikanın kendiliğinden dolması puanlama penceresinin bitişidir; gerçek konuşma süresi olarak kabul edilmez. Bu pencere <b>eksik/eski süreleri düzeltmek</b> içindir. Konuşmayan öğrenci 00:00 kalabilir; her okulun toplamı sıfırdan büyük olmalıdır.</p>
                <div class="sure-student-grid">${panel('huk',m.hukOkul)}${panel('muh',m.muhOkul)}</div>
                <p class="sure-hint">Puan eşitliğinde, toplam konuşma süresi daha kısa olan okul galip sayılır. Süreler yeniden kaydedilirse tüm öğrenci kayıtları bir arada güncellenir.</p>
                ${saltOkunur?'':`<button class="btn" style="background:var(--success)" onclick="sureFirebaseKaydet()">☁ Öğrenci Sürelerini Kaydet</button>`}
                <button class="btn" onclick="sureModalKapat()">Kapat</button>
                </div></div>`;
            sureTakimToplamlariniGuncelle();
    }
    async function sureModalAc(kategori,macId) {
        if(!navigator.onLine||!firebaseBagli)return alert('Süre kaydı için Firebase bağlantısı gerekli.');
        try {
            const m=await yoneticiMaciniHazirla(kategori,macId);
            if(!m?.hukOkul||!m?.muhOkul)throw new Error('Maçın iki okulu bulunamadı.');
            if(m.durum!=='acik' && !sureKapanmisMacKaydiIzni(m))throw new Error('İptal/sonuçsuz maçların süresi değiştirilemez.');
            const [oSnap,pSnap]=await Promise.all([
                db.ref('okullar/'+kategori).once('value'),
                db.ref('puanlar/'+kategori).once('value'),
                okulEslemeleriniYukle(kategori)
            ]);
            const okullar=puanlamaRosteriGetir(oSnap);
            const puandan=surePuandanOgrenciListesi(pSnap,macId);
            sureModalKapat();
            sureKurtarmaBaslat({kategori,macId,mac:m,okullar,puandan});
        }catch(err){alert('Süre ekranı açılamadı: '+(err?.message||err));}
    }
    async function sureFirebaseKaydet() {
        if(!aktifSureModal||!navigator.onLine||!firebaseBagli)return alert('Süre kaydı için Firebase bağlantısı gereklidir.');
        sureAktifSayaciDurdur();
        const {kategori,macId,mac,oncekiGuncelleme,ogrenciler,kaynaklar}=aktifSureModal;
        const detay={huk:[],muh:[]};const toplam={huk:0,muh:0};
        for(const taraf of ['huk','muh']){
            for(let i=0;i<ogrenciler[taraf].length;i++){
                const text=document.getElementById(`sureTakim${taraf}_${i}`)?.value||'';
                const sn=sureAlaniniCoz(text);
                if(sn===null)return alert(ogrenciler[taraf][i]+' için süre geçersiz. Biçim dakika:saniye (örnek 03:25) olmalı.');
                detay[taraf].push({ad:ogrenciler[taraf][i],saniye:sn});toplam[taraf]+=sn;
            }
            if(!toplam[taraf])return alert((taraf==='huk'?mac.hukOkul:mac.muhOkul)+' toplam süresi 00:00 olamaz.');
        }
        const kapaliBelgeleme=mac.durum==='kapali' && sureKapanmisMacKaydiIzni(mac);
        if(kapaliBelgeleme&&!adminYetkiliMi())return alert('Kesinleşmiş maçın süresini yalnız yetkili yönetici düzeltebilir.');
        if(mac.durum==='kapali'&&!kapaliBelgeleme)return alert('Bu kapalı maçın sonucu doğrulanamadı.');
        if(kapaliBelgeleme && !confirm('KESİNLEŞMİŞ MAÇ · GERİYE DÖNÜK SÜRE BELGESİ\n\nBu kayıtta yalnız öğrenci konuşma süreleri güncellenecek. Galip, jüri puanları ve resmî fikstür sonucu değişmeyecek. Denetim kaydı oluşturulacak. Devam edilsin mi?'))return;
        const auditRef=kapaliBelgeleme?db.ref(`arsiv/sureDuzeltmeleri/${kategori}/${Date.now()}_${macId}`):null;
        if(auditRef){
            try{await auditRef.set({macId,kategori,islem:'kapali_maca_geriye_donuk_sure_belgesi',
                oncekiSure:mac.sureEsitlik||null,sonrakiSure:{ogrenciler:detay,toplam},
                orijinalSonuc:mac.sonuc,createdAt:firebase.database.ServerValue.TIMESTAMP,durum:'bekliyor'});}
            catch(e){return alert('Denetim kaydı oluşturulamadı; süre değiştirilmedi: '+String(e?.message||e));}
        }
        try{
            if(mac.sureEsitlik)await macSureYedeginiKaydet(kategori,macId,mac.sureEsitlik,'manuel_sure_degisim_oncesi')
                .catch(e=>console.warn('Önceki süre yedeği alınamadı:',e));
            const r=await db.ref(`maclar/${kategori}/${macId}`).transaction(cur=>{
                if(!cur||skorEslesmeAnahtari(cur.hukOkul)!==skorEslesmeAnahtari(mac.hukOkul)||skorEslesmeAnahtari(cur.muhOkul)!==skorEslesmeAnahtari(mac.muhOkul))return;
                if(kapaliBelgeleme){
                    if(cur.durum!=='kapali'||!sureKapanmisMacKaydiIzni(cur)||
                        JSON.stringify(cur.sonuc||{})!==JSON.stringify(mac.sonuc||{}))return;
                }else if(cur.durum!=='acik')return;
                if((cur.sureEsitlik?.updatedAt||0)!==oncekiGuncelleme)return;
                cur.sureEsitlik={hukOkul:cur.hukOkul,muhOkul:cur.muhOkul,hukSaniye:toplam.huk,muhSaniye:toplam.muh,ogrenciler:detay,
                        kaynak:'manuel',kaynaklar:{huk:aktifSureModal.kaynaklar.huk,muh:aktifSureModal.kaynaklar.muh},updatedAt:Date.now()};
                cur.ogrenciKaynaklari={...cur.ogrenciKaynaklari};
                for(const taraf of ['huk','muh'])if(kaynaklar[taraf]&&kaynaklar[taraf]!=='__PUAN__')
                    cur.ogrenciKaynaklari[taraf]=kaynaklar[taraf];
                cur.updatedAt=Date.now();return cur;
            },undefined,false);
            if(!r.committed)return alert('Süre kaydı başka cihazda değişti veya maç kapatıldı. Tekrar açıp kontrol edin.');
            await okulEslemesiKaydet(kategori,[[mac.hukOkul,kaynaklar.huk],[mac.muhOkul,kaynaklar.muh]])
                .catch(e=>console.warn('Okul eşleştirme kaydedilemedi:',e));
            await macSureYedeginiKaydet(kategori,macId,r.snapshot.val()?.sureEsitlik,'manuel_sure_guncellemesi')
                .catch(e=>console.warn('Manuel süre yedeği yazılamadı:',e));
            sureModalKapat();
            if(auditRef){
                try{await auditRef.update({durum:'kaydedildi',kayitAt:firebase.database.ServerValue.TIMESTAMP});}
                catch(e){console.warn('Süre değişikliği denetim durum güncellenemedi',e);}
            }
            alert(`Öğrenci süreleri kaydedildi. ${mac.hukOkul}: ${sureyiMetneDonustur(toplam.huk)} · ${mac.muhOkul}: ${sureyiMetneDonustur(toplam.muh)}`);
        }catch(err){alert('Süreler kaydedilemedi: '+(err?.message||err));}
    }
