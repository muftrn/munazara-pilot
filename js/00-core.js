
    const APP_VERSION = '3.67 · Tahmini Süre Toplamı';
    const krit = [
        {t:"Argüman Mantıklı ve Tutarlı mı?", m:5}, {t:"Argümanlar Örneklerle Destekleniyor mu?", m:5}, {t:"Argümanın Güncel ve Bilimsel Verilere Dayanıyor mu?", m:5},
        {t:"Ses Tonu ve Vurgu", m:10}, {t:"Jest ve Mimiklerin Etkin Kullanımı", m:10}, {t:"Göz Teması ve Konuşma Hızı", m:5},
        {t:"Materyal Kullanımı", m:5}, {t:"Karşıt Görüşe Cevap Verebilme", m:10}, {t:"Saygılı ve Etkin Üslup Kullanımı", m:10},
        {t:"Tartışmanın Farklı ve Derin Bir Biçimde Ele Alınması", m:10}, {t:"Konuşma Süresini Etkin Kullanabiliyor mu?", m:10},
        {t:"Konuşma İyi Planlanmış mı?", m:10}, {t:"Konuşma Esnasında Konu Bütünlüğü Sağlanıyor mu?", m:5}
    ];

    const BEKLENEN_JURILER = ['1. Jüri', '2. Jüri', '3. Jüri'];
    const kSifre = "MTk5Mg==";
    const JURI_OTURUM_KEY = 'munazaraJuriOturumuV3';
    const OFFLINE_QUEUE_KEY = 'munazaraOfflineQueueV3';
    const CLIENT_ID_KEY = 'munazaraClientIdV1';
    const TURN_CACHE_PREFIX = 'turnuvaCacheV3_';

    let aktifMacSecimleri = JSON.parse(localStorage.getItem('aktifMacSecimleri')) || {
        kategori: 'ORTAOKUL', hukOkul: '', muhOkul: '', taraf: '', juri: '', juriAd: '', ogr: '', okul: '', macId: ''
    };
    let secimler = { ...aktifMacSecimleri };
    let verilenPuanlar = {};
    let puanGonderiliyor = false;
    let sonRaporVerisi = null;
    let firebaseBagli = false;
    let aktifJuriListenerRef = null;
    let aktifJuriMacListenerRef = null;
    let aktifCanliPanelRefs = [];
    let aktifTurnuvaRef = null;
    const JURI_CANLI_DURUM_YOLU='arsiv/juriCanliDurumlari';
    let juriCanliDurumAktifYol='';
    let juriCanliDisconnectKaydiYol='';
    let juriCanliTakipYenileTick=null;

    const FIKSTUR_ISTISNA_YOLU = 'fikstur/tekSalon_2026_2027';
    let okulEslemeleriCache = { ORTAOKUL: {}, 'LİSE': {} };

    function toastGoster(mesaj, tur='info', sureMs=3200) {
        let stack = document.getElementById('appToastStack');
        if (!stack) {
            stack = document.createElement('div');
            stack.id = 'appToastStack';
            stack.className = 'app-toast-stack';
            document.body.appendChild(stack);
        }
        const el = document.createElement('div');
        el.className = 'app-toast ' + (tur || 'info');
        el.textContent = String(mesaj || '');
        stack.appendChild(el);
        setTimeout(() => { el.remove(); }, Math.max(1200, Number(sureMs) || 3200));
    }

    function puanMetniNormalize(v) {
        return String(v ?? '').normalize('NFC').trim();
    }

    const KISALTMA_KELIMELER = new Set(['İHL','MTAL','AL','FL','AİHL','BİLSEM','TOBB','İMKB','MEB','MEM','OSB','M.T.A.L.','İ.H.L.']);
    function turkceBasHarfleriBuyut(metin) {
        const temiz = puanMetniNormalize(metin).replace(/\s+/g, ' ');
        if (!temiz) return '';
        return temiz.split(' ').map(kelime => {
            if (!kelime) return '';
            const ust = kelime.toLocaleUpperCase('tr-TR');
            if (KISALTMA_KELIMELER.has(ust)) return ust;
            const ilk = kelime.slice(0, 1).toLocaleUpperCase('tr-TR');
            const geri = kelime.slice(1).toLocaleLowerCase('tr-TR');
            return ilk + geri;
        }).join(' ');
    }

    function yerelGunAnahtari(zamanDamgasi=Date.now()) {
        const n = new Date(zamanDamgasi);
        return `${n.getFullYear()}-${String(n.getMonth()+1).padStart(2,'0')}-${String(n.getDate()).padStart(2,'0')}`;
    }

    function guvenliOkulAnahtari(ad) {
        return puanMetniNormalize(ad).toLocaleLowerCase('tr-TR')
            .replace(/ı/g,'i').replace(/i\u0307/g,'i')
            .normalize('NFD').replace(/[\u0300-\u036f]/g,'')
            .replace(/[^a-z0-9]/g,'');
    }

    function fiksturIstisnaNorm(str) {
        return String(str||'').normalize('NFC').replace(/\s+/g,' ').trim().toLocaleLowerCase('tr-TR');
    }

    function turnuvaRef(kategori=secimler.kategori) {
        return db.ref('turnuva/'+kategori);
    }

    async function okulEslemeleriniYukle(kategori=secimler.kategori) {
        try {
            const snap = await db.ref('okulEslemeleri/'+kategori).once('value');
            const val = snap.val() || {};
            okulEslemeleriCache[kategori] = (val && typeof val === 'object') ? val : {};
        } catch (err) {
            console.warn('Okul eşleştirmeleri okunamadı:', err);
        }
        return okulEslemeleriCache[kategori] || {};
    }

    function okulEslemesiBul(kategori, fiksturAdi, kayitliOkullar) {
        const key = guvenliOkulAnahtari(fiksturAdi);
        if (!key) return '';
        const kayit = okulEslemeleriCache[kategori]?.[key] || '';
        if (kayit && Array.isArray(kayitliOkullar?.[kayit]) && kayitliOkullar[kayit].length) return kayit;
        return '';
    }

    async function okulEslemesiKaydet(kategori, ciftler) {
        const updates = {};
        for (const [fiksturAdi, kayitliOkul] of (ciftler || [])) {
            const key = guvenliOkulAnahtari(fiksturAdi);
            if (!key || !kayitliOkul || kayitliOkul === '__PUAN__') continue;
            updates[key] = kayitliOkul;
        }
        if (!Object.keys(updates).length) return;
        await db.ref('okulEslemeleri/'+kategori).update(updates);
        okulEslemeleriCache[kategori] = { ...(okulEslemeleriCache[kategori] || {}), ...updates };
    }

    function htmlEscape(v) {
        return String(v ?? '').replace(/[&<>'"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;',"'":'&#39;','"':'&quot;'}[c]));
    }

    function base64Utf8Coz(b64) {
        const raw = atob(b64);
        const bytes = new Uint8Array(raw.length);
        for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
        return new TextDecoder('utf-8').decode(bytes);
    }

    function hash32(str, seed=2166136261) {
        let h = seed >>> 0;
        for (let i = 0; i < str.length; i++) {
            h ^= str.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        return (h >>> 0).toString(16).padStart(8, '0');
    }

    function getClientId() {
        let id = localStorage.getItem(CLIENT_ID_KEY);
        if (!id) {
            id = 'c_' + hash32(String(Date.now()) + '|' + Math.random(), 2166136261) + hash32(navigator.userAgent || '', 3339675911);
            localStorage.setItem(CLIENT_ID_KEY, id);
        }
        return id;
    }

    function macEtiketi(hukOkul, muhOkul) {
        return `${puanMetniNormalize(hukOkul)} VS ${puanMetniNormalize(muhOkul)}`;
    }

    function macKimligiOlustur(kategori, hukOkul, muhOkul) {
        const temel = [kategori, hukOkul, muhOkul].map(puanMetniNormalize).join('|').toLocaleLowerCase('tr-TR');
        return 'm_' + hash32(temel, 2166136261) + hash32(temel, 3339675911);
    }

    function macEskiEtiketi(hukOkul, muhOkul) {
        return `${hukOkul}-vs-${muhOkul}`;
    }

    function kayitMacId(v) {
        if (v?.macId) return v.macId;
        const s = v?.secim || {};
        if (s.hukOkul && s.muhOkul) return macKimligiOlustur(s.kategori || v.kategori || '', s.hukOkul, s.muhOkul);
        if (v?.mac) return 'legacy_' + hash32(String(v.mac).toLocaleLowerCase('tr-TR'));
        return 'legacy_genel';
    }

    // Eski puanlarda macId eski/yanlış kalmış olsa bile yalnızca aynı kategori ve
    // aynı iki okulun eşleşmesi doğrulanırsa bu maça bağla. Farklı maça puan taşımaz.
    function puanKaydiBuMacaAitMi(v,macId,m,kategori){
        if(kayitMacId(v)===macId)return true;
        const s=v?.secim||{};
        const kayitKategori=String(s.kategori||v.kategori||'').toLocaleUpperCase('tr-TR');
        const hedefKategori=String(kategori||m?.kategori||secimler.kategori||'').toLocaleUpperCase('tr-TR');
        if(!kayitKategori||!hedefKategori||kayitKategori!==hedefKategori)return false;
        if(!s.hukOkul||!s.muhOkul||!m?.hukOkul||!m?.muhOkul)return false;
        return okulCiftiEslesiyor(s.hukOkul,s.muhOkul,m.hukOkul,m.muhOkul);
    }

    // Tarafı okul adına göre çöz; okul adı yoksa kayıtlı takım sırasını kullan.
    // Eski kaydın Hükümet/Muhalefet sırası ters olsa bile puan yanlış takıma yazılmaz.
    function puanKaydiTarafiniBul(v,m){
        const s=v?.secim||{};
        const okul=skorEslesmeAnahtari(s.okul);
        const h=new Set([m?.hukOkul,m?.ogrenciKaynaklari?.huk].map(skorEslesmeAnahtari).filter(Boolean));
        const u=new Set([m?.muhOkul,m?.ogrenciKaynaklari?.muh].map(skorEslesmeAnahtari).filter(Boolean));
        const hMi=!!okul&&h.has(okul),uMi=!!okul&&u.has(okul);
        if(hMi!==uMi)return hMi?'huk':'muh';
        const recorded=s.taraf==='HÜKÜMET'?'huk':s.taraf==='MUHALEFET'?'muh':'';
        if(!recorded)return '';
        const sh=skorEslesmeAnahtari(s.hukOkul),sm=skorEslesmeAnahtari(s.muhOkul);
        const th=skorEslesmeAnahtari(m?.hukOkul),tm=skorEslesmeAnahtari(m?.muhOkul);
        if(sh&&sm&&th&&tm){
            if(sh===th&&sm===tm)return recorded;
            if(sh===tm&&sm===th)return recorded==='huk'?'muh':'huk';
        }
        return recorded;
    }

    function kayitMacEtiketi(v) {
        if (v?.macEtiketi) return v.macEtiketi;
        const s = v?.secim || {};
        if (s.hukOkul && s.muhOkul) return macEtiketi(s.hukOkul, s.muhOkul);
        return String(v?.mac || 'Genel').replace('-vs-', ' VS ');
    }

    // Aynı jüri koltuğunda görev yapan asıl ve yedek öğretmenler ayrı değerlendirmedir.
    // Cihaz kimliği kullanılmaz: aynı öğretmen başka tablette devam ederse aynı kişi sayılır.
    function juriPuanlayiciKimligi(secimObj){
        const s=secimObj?.secim||secimObj||{};
        const rol=puanMetniNormalize(s.juri||'').replace(/\s+/g,' ').toLocaleLowerCase('tr-TR');
        const ad=puanMetniNormalize(s.juriAd||'').replace(/\s+/g,' ').toLocaleLowerCase('tr-TR');
        const fallback=puanMetniNormalize(s.juriOturumId||s.oturumId||s.juriClientId||s.clientId||'');
        return rol+'|'+(ad||(fallback?'oturum:'+fallback:'kimlik-eksik'));
    }
    function puanKayitKimligi(secimObj, macId) {
        const s = secimObj || {};
        const temel = [
            s.kategori, macId, s.okul, s.ogr, s.juri,
            juriPuanlayiciKimligi(s), s.taraf
        ].map(puanMetniNormalize).join('|').toLocaleLowerCase('tr-TR');
        return 'p_' + hash32(temel, 2166136261) + hash32(temel, 3339675911);
    }

    // Eski rastgele anahtarlı mükerrer puan kayıtları yalnızca ana puan başarıyla
    // kaydedildikten sonra arka planda temizlenir; bu işlem başka jüri kayıtlarını etkilemez.
    function eskiJuriPuanMukerrerleriniTemizle(kategori,kayitId,kanonikAnahtar){
        void db.ref(`puanlar/${kategori}`).once('value').then(snapshot=>{
            const silinecek=[];
            snapshot.forEach(c=>{
                if(c.key===kanonikAnahtar)return;
                const v=c.val();
                if(!v||!v.secim||!v.puanlar)return;
                if(puanKayitKimligi(v.secim,kayitMacId(v))===kayitId)
                    silinecek.push(db.ref(`puanlar/${kategori}/${c.key}`).remove());
            });
            return Promise.allSettled(silinecek);
        }).catch(err=>console.warn('Eski mükerrer puanları arka planda temizleme başarısız:',err));
    }

    function puanToplami(v) {
        const p = (v && v.puanlar) || {};
        return krit.reduce((toplam, _k, i) => toplam + Number(p[i] ?? p[String(i)] ?? 0), 0);
    }

    function snapshotKayitlariniTekillestir(snapshot) {
        const map = new Map();
        if (!snapshot) return [];
        snapshot.forEach(c => {
            const v = c.val();
            if (!v || !v.secim || !v.puanlar) return;
            const mid = kayitMacId(v);
            const dogalId = puanKayitKimligi(v.secim, mid);
            map.set(dogalId, { ...v, macId: mid, macEtiketi: kayitMacEtiketi(v), _firebaseKey: c.key, _dogalId: dogalId });
        });
        return Array.from(map.values());
    }

    function macOgrenciAliasAnahtari(ad){
        const key=puanMetniNormalize(ad).replace(/\s+/g,' ').toLocaleLowerCase('tr-TR');
        return 'a_'+hash32(key,2166136261)+hash32(key,3339675911);
    }
    function macOgrenciAdiniCoz(mac,ad){
        let current=puanMetniNormalize(ad),aliases=mac?.ogrenciAdEslemeleri||{};
        const seen=new Set();
        for(let i=0;i<12&&current;i++){
            const key=macOgrenciAliasAnahtari(current);
            if(seen.has(key))break;
            seen.add(key);
            const next=puanMetniNormalize(aliases[key]||'');
            if(!next||next===current)break;
            current=next;
        }
        return current;
    }
    function ogrenciGrupKimligi(v,mac=null) {
        const s=v?.secim||{};
        const ogr=macOgrenciAdiniCoz(mac,(s.ogr||'').split(' (')[0]);
        return [kayitMacId(v),s.okul||'',ogr].map(puanMetniNormalize).join('|');
    }

    function secimleriKaydet() {
        localStorage.setItem('aktifMacSecimleri', JSON.stringify(secimler));
    }

    // Puan taslakları jüri koltuğu + öğrenci bazında ayrıdır; her seçim önce cihazda,
    // bağlantı varsa ayrıca Firebase'de saklanır. Resmî puan kaydı oluşmadan silinmez.
    const PUAN_TASLAK_KEY_PREFIX='munazaraPuanTaslakV1_';
    let aktifPuanTaslak=null;
    function puanTaslakBaglamiOlustur(mac,oturum){
        const secim={...secimler,macId:mac.id,juri:oturum.juri,juriAd:oturum.ad,
            juriOturumId:oturum.oturumId,juriClientId:oturum.clientId||getClientId(),
            juriYedekMi:!!oturum.yedekMi,juriYedekYerine:oturum.yedekYerine||'',
            juriAsilinAdi:oturum.asilinAdi||'',juriGunKey:oturum.gunKey,juriKategori:oturum.kategori};
        const kayitId=puanKayitKimligi(secim,mac.id);
        return {
            kategori:secimler.kategori,macId:mac.id,kayitId,secim,
            localKey:PUAN_TASLAK_KEY_PREFIX+secimler.kategori+'_'+mac.id+'_'+kayitId,
            cloudPath:`puanTaslaklari/${secimler.kategori}/${mac.id}/${kayitId}`
        };
    }
    function puanTaslakVerisiOlustur(ctx){
        return {secim:ctx.secim,macId:ctx.macId,puanlar:{...verilenPuanlar},
            clientId:getClientId(),localUpdatedAt:Date.now(),durum:'taslak'};
    }
    function puanTaslaginiKaydet(){
        const ctx=aktifPuanTaslak;if(!ctx)return;
        const veri=puanTaslakVerisiOlustur(ctx);
        try{localStorage.setItem(ctx.localKey,JSON.stringify(veri));}
        catch(err){console.warn('Puan taslağı cihazda saklanamadı:',err);}
        const durum=document.getElementById('puanTaslakDurumu');
        if(durum)durum.textContent='Taslak cihazda kaydedildi; Firebase yedeği kontrol ediliyor…';
        if(navigator.onLine&&firebaseBagli){
            const oturum=juriOturumuGetir();
            void juriKoltukSahipliginiAl(oturum).then(kilit=>{
                if(!kilit.ok){
                    if(aktifPuanTaslak===ctx&&document.getElementById('puanTaslakDurumu'))
                        document.getElementById('puanTaslakDurumu').textContent='⚠ Bu cihaz jüri koltuğunu devretmiş; bulut taslağına yazılmadı. Cihaz taslağı korundu.';
                    return null;
                }
                return db.ref(ctx.cloudPath).transaction(cur=>{
                    const tamamlandiAt=Number(cur?.tamamlandiAt||0);
                    if(cur?.durum==='gonderildi'&&tamamlandiAt>=Number(veri.localUpdatedAt||0))return cur;
                    if(Number(cur?.localUpdatedAt||0)>Number(veri.localUpdatedAt||0))return cur;
                    return {...veri,updatedAt:firebase.database.ServerValue.TIMESTAMP};
                },undefined,false);
            }).then(result=>{
                if(!result)return;
                if(aktifPuanTaslak===ctx&&document.getElementById('puanTaslakDurumu'))
                    document.getElementById('puanTaslakDurumu').textContent=result.committed
                        ?'✓ Taslak cihazda ve Firebase’de otomatik kaydedildi.':'✓ Daha yeni bir taslak veya gönderim kaydı korundu.';
            }).catch(err=>{
                console.warn('Firebase puan taslağı yedeklenemedi:',err);
                if(aktifPuanTaslak===ctx&&document.getElementById('puanTaslakDurumu'))
                    document.getElementById('puanTaslakDurumu').textContent='⚠ Taslak bu cihazda saklandı; Firebase yedeği yazılamadı.';
            });
        }else if(durum)durum.textContent='⚠ Taslak bu cihazda saklandı; bağlantı gelince bulut yedeği alınacak.';
    }
    async function puanTaslaginiGeriYukle(ctx){
        if(!ctx)return;
        let veri=null,kaynak='cihaz';
        try{veri=JSON.parse(localStorage.getItem(ctx.localKey)||'null');}catch(_){}
        if(navigator.onLine&&firebaseBagli){
            try{
                const snap=await db.ref(ctx.cloudPath).once('value');
                const bulut=snap.val();
                const yerelAt=Number(veri?.localUpdatedAt||0);
                if(bulut?.durum==='gonderildi'&&Number(bulut.tamamlandiAt||0)>=yerelAt){
                    try{localStorage.removeItem(ctx.localKey);}catch(_){}
                    veri=null;
                }else if(bulut&&bulut.puanlar&&(!veri||Number(bulut.localUpdatedAt||0)>=yerelAt)){
                    veri=bulut;kaynak='Firebase';
                }
            }catch(err){console.warn('Bulut puan taslağı okunamadı:',err);}
        }
        if(aktifPuanTaslak!==ctx||!document.getElementById('kriterListesi'))return;
        if(Object.keys(verilenPuanlar||{}).length)return; // Okuma sürerken yapılan yeni seçimleri ezme.
        const restored={};
        for(let i=0;i<krit.length;i++){
            const p=Number(veri?.puanlar?.[i]??veri?.puanlar?.[String(i)]);
            if(Number.isInteger(p)&&p>=1&&p<=krit[i].m)restored[i]=p;
        }
        if(!Object.keys(restored).length){
            const d=document.getElementById('puanTaslakDurumu');
            if(d)d.textContent='Taslak yedekleme hazır: her kriter seçimi otomatik saklanır.';
            if(typeof puanlamaIlerlemesiniGuncelle==='function')puanlamaIlerlemesiniGuncelle();
            return;
        }
        verilenPuanlar=restored;
        document.querySelectorAll('#kriterListesi .kriter-card').forEach((kart,i)=>{
            const secili=restored[i];
            if(!secili)return;
            kart.querySelectorAll('.puan-btn').forEach(btn=>{
                if(Number(btn.textContent.trim())===secili)btn.classList.add('selected');
            });
        });
        try{localStorage.setItem(ctx.localKey,JSON.stringify(veri));}catch(_){}
        if(typeof puanlamaIlerlemesiniGuncelle==='function')puanlamaIlerlemesiniGuncelle();
        const d=document.getElementById('puanTaslakDurumu');
        if(d)d.textContent=`↩ ${Object.keys(restored).length}/13 kriter ${kaynak} yedeğinden geri yüklendi.`;
    }
    async function puanTaslaginiSil(ctx){
        if(!ctx)return;
        try{localStorage.removeItem(ctx.localKey);}catch(_){}
        if(navigator.onLine&&firebaseBagli){
            try{
                await db.ref(ctx.cloudPath).transaction(cur=>{
                    if(!cur)return cur;
                    if(cur.durum==='gonderildi')return cur;
                    const now=Date.now();
                    return {...cur,durum:'gonderildi',tamamlandiAt:now,
                        tamamlananLocalUpdatedAt:Number(cur.localUpdatedAt||0)};
                },undefined,false);
            }catch(err){console.warn('Tamamlanan puan taslağı bulutta işaretlenemedi:',err);}
        }
    }

    function LogSifre(metin) {
        return btoa(metin);
    }

    function adminSifreDogrula(mesaj='Yetkili şifresini giriniz:') {
        const girdi = prompt(mesaj);
        if (girdi === null) return false;
        if (LogSifre(girdi.trim()) !== kSifre) {
            alert('Hatalı şifre! Erişim reddedildi.');
            return false;
        }
        sessionStorage.setItem('adminGiris', 'onayli');
        return true;
    }

    function adminYetkiliMi() {
        return sessionStorage.getItem('adminGiris') === 'onayli';
    }

    function juriOturumuGetir() {
        try {
            const oturum=JSON.parse(localStorage.getItem(JURI_OTURUM_KEY)||'null');
            if(!oturum)return null;
            const bugun=yerelGunAnahtari();
            const oturumGunu=oturum.lockedAt?yerelGunAnahtari(oturum.lockedAt):(oturum.gunKey||'');
            if((oturumGunu&&oturumGunu!==bugun)||(oturum.gunKey&&/^\d{4}-\d{2}-\d{2}$/.test(oturum.gunKey)&&oturum.gunKey<bugun)){
                localStorage.removeItem(JURI_OTURUM_KEY);
                if(typeof secimler!=='undefined'&&(secimler.juri||secimler.juriAd)){
                    secimler.juri='';secimler.juriAd='';secimleriKaydet();
                }
                if(firebaseBagli&&navigator.onLine)void juriCihazDurumunuOturumunuKapat(oturum,'yeni_gun_otomatik_kilit_kaldirildi');
                return null;
            }
            let degisti=false;
            if(!oturum.clientId){oturum.clientId=getClientId();degisti=true;}
            if(!oturum.oturumId){oturum.oturumId=juriOturumIdOlustur();degisti=true;}
            if(degisti)localStorage.setItem(JURI_OTURUM_KEY,JSON.stringify(oturum));
            return oturum;
        } catch (_) { return null; }
    }

    async function juriOturumuKilitle(juri, ad) {
        const mac = puanlamaMaclar.get(secimler.macId);
        const baglam = juriSecimBaglami(mac);
        if (!baglam) return alert('Önce tarihi belli bir maç seçin. Günün jüri isimleri maç seçildikten sonra gösterilir.');
        const rolAnahtari = ({'1. Jüri':'asil1','2. Jüri':'asil2','3. Jüri':'asil3'})[juri];
        const temizAd = puanMetniNormalize(ad);
        if (!rolAnahtari || !temizAd) return alert('Günün üç asıl jüri listesinden kendi adınızı seçin.');
        // Asıl jüri girişinde yalnızca aynı gün/kategori için resmî görevlendirilen isim kabul edilir.
        try {
            const snap = await db.ref(`fikstur/tekSalon_2026_2027/juries/${baglam.gunKey}/${baglam.kategori}`).once('value');
            const gorevli = snap.val() || {};
            const resmiAd = puanMetniNormalize(gorevli[rolAnahtari]?.name || '');
            if (!resmiAd || resmiAd !== temizAd) {
                alert('Günün jüri görevlendirmesi değişmiş veya okunamamış. Güncel isimler yeniden yüklenecek; listeden tekrar seçin.');
                void juriPaneliniGuncelle(mac);
                return;
            }
        } catch (err) {
            alert('Günün jüri görevlendirmesi doğrulanamadı. İnternet bağlantısını kontrol edip tekrar deneyin.');
            return;
        }
        const oncekiOturum=juriOturumuGetir();
        if(oncekiOturum)await juriCihazDurumunuOturumunuKapat(oncekiOturum,'juri_kilidi_degisti');
        const oturum = { juri, ad: temizAd, yedekMi:false, gunKey: baglam.gunKey, gunLabel: baglam.gunLabel,
            kategori: baglam.kategori, lockedAt: Date.now(), clientId: getClientId(),oturumId:juriOturumIdOlustur() };
        const sahiplik=await juriKoltukSahipliginiAl(oturum);
        if(!sahiplik.ok){
            alert('Bu jüri koltuğu şu anda '+(sahiplik.current?.ad||'başka bir cihaz')+' tarafından kullanılıyor. Aynı koltuk iki cihazda eşzamanlı açılamaz. Önce diğer cihazdaki oturumu kapatın veya yedek jüri devir işlemini kullanın.');
            return;
        }
        localStorage.setItem(JURI_OTURUM_KEY, JSON.stringify(oturum));
        secimler.juri = juri;
        secimler.juriAd = temizAd;
        secimleriKaydet();
        renderPuanlamaSecim();
        void juriCihazDurumunuGuncelle(true);
        if(typeof sonucDuyuruGoster==='function')sonucDuyuruGoster();
    }

    // Yedek jüri adı ilk ekranda listelenmez. Yalnızca kullanıcı değişim düğmesine
    // bastıktan sonra yedek bilgisi gösterilir ve yerine geçeceği jüri koltuğu seçilir.
    async function yedekJuriOturumuAc(juri) {
        const mac = puanlamaMaclar.get(secimler.macId);
        const baglam = juriSecimBaglami(mac);
        const rolAnahtari = ({'1. Jüri':'asil1','2. Jüri':'asil2','3. Jüri':'asil3'})[juri];
        if (!baglam) return alert('Önce tarihi belli bir maç seçin.');
        if (!rolAnahtari) return alert('Geçerli bir jüri koltuğu seçin.');
        let yedekAd = '', asilAd = '';
        try {
            const snap = await db.ref(`fikstur/tekSalon_2026_2027/juries/${baglam.gunKey}/${baglam.kategori}`).once('value');
            const roster = snap.val() || {};
            yedekAd = puanMetniNormalize(roster.yedek?.name || '');
            asilAd = puanMetniNormalize(roster[rolAnahtari]?.name || '');
        } catch (err) {
            return alert('Yedek jüri görevlendirmesi doğrulanamadı. İnternet bağlantısını kontrol edip tekrar deneyin.');
        }
        if (!yedekAd || /^(protokol|belirlenecek|[-—]+)$/i.test(yedekAd))
            return alert('Bu gün ve kategori için kullanılabilir bir yedek jüri görevlendirmesi bulunamadı.');
        const soru = `${yedekAd}, ${juri} (${asilAd || 'asıl jüri'}) koltuğunun yerine görevlendirilecek.\n\nBu değişikliği bu cihazdaki jüri oturumu için uygulayalım mı?`;
        if (!confirm(soru)) return;
        // Puan kaydında 1./2./3. jüri rolü korunur; yedek kişi seçilen koltuğa vekâleten puan girer.
        const oncekiOturum=juriOturumuGetir();
        if(oncekiOturum)await juriCihazDurumunuOturumunuKapat(oncekiOturum,'juri_kilidi_degisti');
        const oturum = {
            juri, ad: yedekAd, yedekMi:true, yedekYerine:juri, asilinAdi:asilAd,
            gunKey:baglam.gunKey, gunLabel:baglam.gunLabel, kategori:baglam.kategori,
            lockedAt:Date.now(), clientId:getClientId(),oturumId:juriOturumIdOlustur()
        };
        const sahiplik=await juriKoltukSahipliginiAl(oturum);
        if(!sahiplik.ok){
            alert('Yedek jüri koltuğu devralamadı: '+(sahiplik.reason||'Merkezi sahiplik doğrulanamadı.'));
            return;
        }
        localStorage.setItem(JURI_OTURUM_KEY, JSON.stringify(oturum));
        secimler.juri = juri;
        secimler.juriAd = yedekAd;
        secimleriKaydet();
        renderPuanlamaSecim();
        void juriCihazDurumunuGuncelle(true);
        if(typeof sonucDuyuruGoster==='function')sonucDuyuruGoster();
    }

    async function yedekJuriDegisimPaneliniAc() {
        const panel = document.getElementById('juriOturumPanel');
        if (!panel) return;
        const onceki = document.getElementById('yedekJuriDegisimAlan');
        if (onceki) { onceki.remove(); return; }
        const mac = puanlamaMaclar.get(secimler.macId);
        const baglam = juriSecimBaglami(mac);
        if (!baglam) return alert('Önce tarihi belli bir maç seçin. Yedek jüri o gün ve kategoriye göre getirilir.');

        const alan = document.createElement('div');
        alan.id = 'yedekJuriDegisimAlan';
        alan.style.cssText = 'margin-top:14px;padding:14px;background:#111c31;border:1px solid #a16207;border-radius:10px;';
        alan.innerHTML = '<div style="font-size:13px;font-weight:800;color:#fcd34d;margin-bottom:6px;">Yedek jüriyle değiştir</div>' +
            '<div style="font-size:12px;color:#cbd5e1;line-height:1.5;margin-bottom:10px;">Yedek jüri yalnızca seçtiğiniz asıl jüri koltuğunun yerine geçer. Normal jüri listesine eklenmez.</div>' +
            '<div id="yedekJuriBilgi" style="font-size:13px;color:#f8fafc;">Günün yedek jüri görevlendirmesi yükleniyor…</div>';
        panel.appendChild(alan);
        try {
            const snap = await db.ref(`fikstur/tekSalon_2026_2027/juries/${baglam.gunKey}/${baglam.kategori}`).once('value');
            if (!document.getElementById('yedekJuriDegisimAlan')) return;
            const roster = snap.val() || {};
            const yedek = roster.yedek || {};
            const yedekAd = puanMetniNormalize(yedek.name || '');
            const bilgi = document.getElementById('yedekJuriBilgi');
            if (!yedekAd || /^(protokol|belirlenecek|[-—]+)$/i.test(yedekAd)) {
                bilgi.textContent = 'Bu gün ve kategori için kullanılabilir bir yedek jüri görevlendirmesi yok.';
                bilgi.style.color = '#fed7aa';
                return;
            }
            bilgi.textContent = `${yedekAd}${yedek.school && yedek.school !== '-' ? ' · '+yedek.school : ''}`;
            const etiket = document.createElement('label');
            etiket.htmlFor = 'yedekJuriKoltukSec';
            etiket.style.cssText = 'display:block;margin-top:12px;font-size:12px;color:#cbd5e1;';
            etiket.textContent = 'Hangi jüri koltuğunun yerine geçecek?';
            const select = document.createElement('select');
            select.id = 'yedekJuriKoltukSec';
            select.style.marginTop = '5px';
            const roller = [['1. Jüri','asil1'],['2. Jüri','asil2'],['3. Jüri','asil3']];
            const oturum = juriOturumuGetir();
            for (const [rol, anahtar] of roller) {
                const kisi = roster[anahtar] || {};
                const isim = puanMetniNormalize(kisi.name || '');
                const opt = document.createElement('option');
                opt.value = rol;
                opt.textContent = `${rol}${isim && !/^(protokol|belirlenecek|[-—]+)$/i.test(isim) ? ' · '+isim : ''}`;
                if (oturum && oturum.juri === rol) opt.selected = true;
                select.appendChild(opt);
            }
            const uygula = document.createElement('button');
            uygula.className = 'btn';
            uygula.style.cssText = 'margin:10px 0 0;background:#92400e;border-color:#b45309;';
            uygula.textContent = 'Bu yedek jüriyle değiştir';
            uygula.onclick = () => { void yedekJuriOturumuAc(select.value); };
            alan.append(etiket, select, uygula);
        } catch (err) {
            const bilgi = document.getElementById('yedekJuriBilgi');
            if (bilgi) { bilgi.textContent = 'Yedek jüri listesi yüklenemedi. İnternet bağlantısını kontrol edip tekrar deneyin.'; bilgi.style.color = '#fed7aa'; }
        }
    }

    function juriOturumunuSifirla() {
        if (!confirm('Bu cihazdaki jüri oturumunu sıfırlamak istiyor musunuz? Girilmiş puanlar ve fikstür SİLİNMEYECEK; yalnızca bu cihazdaki jüri kilidi kaldırılacak.')) return;
        const eskiOturum=juriOturumuGetir();
        if(eskiOturum)void juriCihazDurumunuOturumunuKapat(eskiOturum,'juri_oturumu_kapatildi');
        localStorage.removeItem(JURI_OTURUM_KEY);
        secimler.juri = '';
        secimler.juriAd = '';
        secimleriKaydet();
        renderPuanlamaSecim();
    }

    function offlineKuyrukGetir() {
        try { return JSON.parse(localStorage.getItem(OFFLINE_QUEUE_KEY) || '{}') || {}; } catch (_) { return {}; }
    }

    function juriCanliDurumSlotu(oturum){
        return ({'1. Jüri':'juri1','2. Jüri':'juri2','3. Jüri':'juri3'})[oturum?.juri]||'';
    }
    function juriCanliDurumRefOlustur(oturum){
        const slot=juriCanliDurumSlotu(oturum);
        if(!slot||!/^\d{4}-\d{2}-\d{2}$/.test(String(oturum?.gunKey||''))||
            !['ortaokul','lise'].includes(String(oturum?.kategori||'')))return null;
        return db.ref(JURI_CANLI_DURUM_YOLU+'/'+oturum.gunKey+'/'+oturum.kategori+'/'+slot);
    }

    // Asıl ve yedek jüri aynı resmî koltuğu kullanır; kilit aynı anda yalnızca
    // bir cihazın o koltuk adına puan/taslak yazabilmesini sağlar.
    const JURI_KOLTUK_KIRA_MS=600000;
    function juriOturumIdOlustur(){
        const raw=String(Date.now())+'|'+Math.random()+'|'+getClientId();
        return 'jo_'+hash32(raw,2166136261)+hash32(raw,3339675911);
    }
    function juriKoltukSahiplikRefOlustur(oturum){
        const ref=juriCanliDurumRefOlustur(oturum);
        if(!ref||!oturum?.ad)return null;
        const evaluator=juriPuanlayiciKimligi({juri:oturum.juri,juriAd:oturum.ad});
        return ref.child('sahiplikler').child('j_'+hash32(evaluator,2166136261));
    }
    async function juriKoltukSahipliginiAl(oturum,options={}){
        if(!oturum||!navigator.onLine||!firebaseBagli)return {ok:false,reason:'Jüri koltuğu Firebase üzerinden doğrulanamadı.'};
        if(!oturum.oturumId||!oturum.clientId||oturum.clientId!==getClientId())
            return {ok:false,reason:'Jüri oturumu bu cihazla eşleşmiyor. Oturumu yeniden kilitleyin.'};
        const ref=juriKoltukSahiplikRefOlustur(oturum);
        if(!ref)return {ok:false,reason:'Jüri koltuğunun gün/kategori bilgisi geçersiz.'};
        const now=Date.now();
        const yeniSahip={
            version:1,oturumId:oturum.oturumId,clientId:oturum.clientId,
            juri:oturum.juri,ad:oturum.ad||'',yedekMi:!!oturum.yedekMi,
            yedekYerine:oturum.yedekYerine||'',asilinAdi:oturum.asilinAdi||'',
            active:true,lastSeenAt:now,expiresAt:now+JURI_KOLTUK_KIRA_MS
        };
        const tx=await ref.transaction(current=>{
            const ayni=current&&current.oturumId===oturum.oturumId&&current.clientId===oturum.clientId;
            const ayniKisiAyniCihaz=current&&current.clientId===oturum.clientId&&
                current.juri===oturum.juri&&puanMetniNormalize(current.ad)===puanMetniNormalize(oturum.ad);
            const suresiDoldu=!current||current.active===false||!Number(current.expiresAt)||Number(current.expiresAt)<=now;
            if(!ayni&&!ayniKisiAyniCihaz&&!suresiDoldu)return;
            return {
                ...yeniSahip,
                claimedAt:(ayni||ayniKisiAyniCihaz)?Number(current.claimedAt||now):now,
                generation:(ayni||ayniKisiAyniCihaz)?Number(current.generation||1):Number(current?.generation||0)+1
            };
        },undefined,false);
        const current=tx.snapshot?tx.snapshot.val():null;
        const ok=!!(tx.committed&&current&&current.oturumId===oturum.oturumId&&current.clientId===oturum.clientId);
        return {ok,current,reason:ok?'':('Bu koltuk şu anda '+(current?.ad||'başka bir jüri oturumu')+' tarafından kullanılıyor.')};
    }
    async function juriKoltukSahipliginiBirak(oturum){
        const ref=juriKoltukSahiplikRefOlustur(oturum);
        if(!ref||!oturum?.oturumId||!oturum?.clientId||!navigator.onLine||!firebaseBagli)return false;
        const now=Date.now();
        const tx=await ref.transaction(current=>{
            if(!current||current.oturumId!==oturum.oturumId||current.clientId!==oturum.clientId)return;
            return {...current,active:false,releasedAt:now,lastSeenAt:now,expiresAt:0};
        },undefined,false);
        return !!tx.committed;
    }
    async function juriKoltukKuyrukKaydiniDogrula(item){
        const kayit=item?.kayit||{},sec=kayit.secim||{};
        const juri=sec.juri||item?.juri||'';
        const clientId=sec.juriClientId||kayit.clientId||'';
        const juriAd=sec.juriAd||'';
        const oturumId=sec.juriOturumId||kayit.juriOturumId||'';
        const kategori=sec.juriKategori||(item?.kategori==='LİSE'?'lise':'ortaokul');
        const gunKey=sec.juriGunKey||'';
        if(!gunKey||!kategori)return {ok:false,reason:'Bu eski çevrimdışı kayıt gün/oturum kimliğini taşımıyor. Yanlış jüri gününe aktarılmasın diye otomatik gönderim durduruldu; kayıt cihaz kuyruğunda korundu.'};
        const aktif=juriOturumuGetir();
        const ayniPuanlayici=!!(aktif&&aktif.juri===juri&&aktif.kategori===kategori&&aktif.gunKey===gunKey&&
            puanMetniNormalize(aktif.ad)===puanMetniNormalize(juriAd));
        if(ayniPuanlayici)await juriKoltukSahipliginiAl(aktif);
        const context=ayniPuanlayici?aktif:{
            juri,clientId,oturumId,ad:juriAd,gunKey,kategori,
            yedekMi:!!sec.juriYedekMi,yedekYerine:sec.juriYedekYerine||'',
            asilinAdi:sec.juriAsilinAdi||''
        };
        const ref=juriKoltukSahiplikRefOlustur(context);
        if(!ref)return {ok:false,reason:'Çevrimdışı puanın jüri koltuğu/gün bilgisi doğrulanamadı.'};
        const snap=await ref.once('value');
        const current=snap.val();
        const kisiAyni=!!clientId&&current?.clientId===clientId&&
            current?.juri===juri&&puanMetniNormalize(current?.ad)===puanMetniNormalize(juriAd);
        const ok=!!(current&&current.active!==false&&Number(current.expiresAt||0)>Date.now()&&
            current.juri===juri&&kisiAyni);
        return {ok,current,reason:ok?'':('Çevrimdışı puan artık bu koltuğun sahibi olmayan '+(juriAd||'eski oturum')+' tarafından gönderilmiş. Yetkili mevcut kullanıcı: '+(current?.ad||'belirsiz')+'.')};
    }
    function juriCihazDurumVerisiOlustur(oturum){
        const queue=offlineKuyrukGetir();
        const pending=Object.values(queue).filter(x=>{
            const kayit=x?.kayit||{};
            return (!kayit.clientId||kayit.clientId===getClientId())&&(kayit.secim?.juri===oturum.juri||x.juri===oturum.juri);
        });
        const last=puanFirebaseAnlikDurum||puanFirebaseDurumuOku()||null;
        const scoringOpen=!!document.getElementById('kriterListesi');
        const selectionOpen=!!document.getElementById('aktifMac');
        const mac=puanlamaMaclar?.get?.(secimler.macId)||null;
        const matchLabel=mac?.etiket||(secimler.hukOkul&&secimler.muhOkul?macEtiketi(secimler.hukOkul,secimler.muhOkul):'');
        return {
            online:true,connectionStatus:'online',
            juri:oturum.juri,ad:oturum.ad||'',yedekMi:!!oturum.yedekMi,
            yedekYerine:oturum.yedekYerine||'',asilinAdi:oturum.asilinAdi||'',
            oturumId:oturum.oturumId||'',gunKey:oturum.gunKey,kategori:oturum.kategori,clientId:getClientId(),
            appVersion:APP_VERSION,screen:scoringOpen?'puanlama':selectionOpen?'juri_secim':'uygulama',
            macId:secimler.macId||'',macEtiketi:matchLabel||'',
            taraf:secimler.taraf||'',okul:secimler.okul||'',
            ogrenci:(secimler.ogr||'').split(' (')[0],
            pendingCount:pending.length,
            lastScoreStatus:last?.durum||'',
            lastScoreMessage:last?.mesaj||'',
            lastScoreAt:Number(last?.updatedAt||0),
            lastScoreStudent:last?.ogr||'',
            lastScoreMatchId:last?.macId||'',
            lastSeenClientAt:Date.now(),
            lastSeenAt:firebase.database.ServerValue.TIMESTAMP
        };
    }
    async function juriCihazDurumunuGuncelle(forceDisconnectRegistration=false){
        const oturum=juriOturumuGetir();
        const ref=juriCanliDurumRefOlustur(oturum);
        if(!ref||!firebaseBagli||!navigator.onLine)return false;
        const sahiplik=await juriKoltukSahipliginiAl(oturum);
        if(!sahiplik.ok)return false;
        const yol=ref.toString();
        if(forceDisconnectRegistration||juriCanliDisconnectKaydiYol!==yol){
            try{
                await ref.onDisconnect().update({
                    online:false,connectionStatus:'offline',
                    disconnectedAt:firebase.database.ServerValue.TIMESTAMP
                });
                juriCanliDisconnectKaydiYol=yol;
            }catch(err){console.warn('Jüri bağlantı kesilme kaydı kurulamadı:',err);}
        }
        try{
            await ref.update(juriCihazDurumVerisiOlustur(oturum));
            juriCanliDurumAktifYol=yol;
            return true;
        }catch(err){
            console.warn('Merkezi jüri canlı durumu güncellenemedi:',err);
            return false;
        }
    }
    async function juriCihazDurumunuOturumunuKapat(oturum,neden='oturum_kapatildi'){
        const ref=juriCanliDurumRefOlustur(oturum);
        if(!ref||!firebaseBagli||!navigator.onLine)return false;
        try{
            await juriKoltukSahipliginiBirak(oturum);
            const liveSnap=await ref.once('value');
            const live=liveSnap.val();
            const ayniCihaz=live?.oturumId
                ?live.oturumId===oturum.oturumId&&live.clientId===oturum.clientId
                :live?.clientId===oturum.clientId&&puanMetniNormalize(live?.ad)===puanMetniNormalize(oturum?.ad);
            if(ayniCihaz)await ref.update({
                online:false,connectionStatus:'oturum_kapali',screen:'kapali',
                closeReason:neden,disconnectedAt:firebase.database.ServerValue.TIMESTAMP,
                lastSeenClientAt:Date.now()
            });
            if(juriCanliDurumAktifYol===ref.toString())juriCanliDurumAktifYol='';
            return true;
        }catch(err){console.warn('Jüri oturum kapanışı merkezi izlemeye yazılamadı:',err);return false;}
    }

    const PUAN_FIREBASE_DURUM_KEY='munazaraPuanFirebaseDurumV1';
    let puanFirebaseAnlikDurum=null;
    function puanFirebaseDurumuOku(){
        try{return JSON.parse(localStorage.getItem(PUAN_FIREBASE_DURUM_KEY)||'null');}catch(_){return null;}
    }
    function puanFirebaseDurumuYaz(durum,mesaj,meta={}){
        const oturum=juriOturumuGetir();
        const kayit={durum,mesaj,kayitId:meta.kayitId||'',macId:meta.macId||'',ogr:meta.ogr||'',
            juri:meta.juri||oturum?.juri||'',juriAd:meta.juriAd||oturum?.ad||'',updatedAt:Date.now()};
        puanFirebaseAnlikDurum=kayit;
        try{
            localStorage.setItem(PUAN_FIREBASE_DURUM_KEY,JSON.stringify(kayit));
            if(adminYetkiliMi())puanBildirimKaydiniEkle(kayit);
        }catch(err){console.warn('Son puan gönderim/bildirim durumu cihazda saklanamadı:',err);}
        puanFirebaseDurumuGoster();
        void juriCihazDurumunuGuncelle();
    }
    function puanDurumTarihiYaz(ts){
        const n=Number(ts||0);return n?new Date(n).toLocaleString('tr-TR'):'Tarih bilgisi yok';
    }
    function puanDurumOzetMetni(){
        const pending=Object.values(offlineKuyrukGetir()).filter(x=>x&&x.kayit);
        const durum=puanFirebaseAnlikDurum||puanFirebaseDurumuOku();
        if(pending.length){
            const problem=pending.some(x=>['yetki_hatasi','mac_kapali','mac_iptal','sure_engeli_arsiv_bekliyor','juri_koltuk_yetkisi_kayboldu'].includes(x.queueStatus)||x.lastError);
            return (problem?'Dikkat: ':'Bekleyen: ')+pending.length+' puan Firebase’de henüz doğrulanmadı.';
        }
        if(durum?.mesaj)return String(durum.mesaj)+' ('+puanDurumTarihiYaz(durum.updatedAt)+')';
        return 'Bu cihazda bekleyen puan yok. Henüz doğrulanmış bir gönderim bilgisi bulunmuyor.';
    }

    const PUAN_BILDIRIM_GECMISI_KEY='munazaraPuanBildirimGecmisiV1';
    const PUAN_BILDIRIM_OKUNDU_KEY='munazaraPuanBildirimOkunduAtV1';
    const ADMIN_PUAN_BILDIRIM_OKUNDU_KEY='munazaraAdminMerkeziPuanBildirimOkunduAtV1';
    let adminMerkeziPuanBildirimleriCache=[];
    function puanBildirimGecmisiOku(){
        try{
            const v=JSON.parse(localStorage.getItem(PUAN_BILDIRIM_GECMISI_KEY)||'[]');
            if(!Array.isArray(v))return [];
            const bugun=yerelGunAnahtari();
            const bugunkuler=v.filter(x=>Number(x?.updatedAt||0)>0&&yerelGunAnahtari(Number(x.updatedAt))===bugun);
            if(bugunkuler.length!==v.length)localStorage.setItem(PUAN_BILDIRIM_GECMISI_KEY,JSON.stringify(bugunkuler));
            return bugunkuler;
        }catch(_){return [];}
    }
    function puanBildirimKaydiniEkle(kayit){
        const rows=puanBildirimGecmisiOku();
        const same=rows[0]&&rows[0].kayitId===kayit.kayitId&&rows[0].durum===kayit.durum&&rows[0].mesaj===kayit.mesaj;
        if(same&&Date.now()-Number(rows[0].updatedAt||0)<3000)return;
        rows.unshift({...kayit});
        localStorage.setItem(PUAN_BILDIRIM_GECMISI_KEY,JSON.stringify(rows.slice(0,25)));
    }
    function adminPuanBildirimZamani(x){
        return Number(x?.updatedAt||x?.updatedClientAt||x?.puanGonderildiAt||x?.clientAt||x?.createdAt||0);
    }
    async function adminPuanBildirimleriniYukle(){
        if(!adminYetkiliMi())return [];
        try{
            const kategoriler=['ORTAOKUL','LİSE'];
            const bugun=yerelGunAnahtari();
            const snaps=await Promise.all(kategoriler.map(k=>db.ref('arsiv/juriSureOlaylari/'+k).limitToLast(300).once('value')));
            const rows=[];
            const silinecekler=[];
            snaps.forEach((snap,i)=>{
                const kategori=kategoriler[i];
                const deletes={};
                snap.forEach(ch=>{
                    const v=ch.val()||{},durum=String(v.durum||'');
                    const stamp=adminPuanBildirimZamani(v);
                    const kayitGunu=stamp>0?yerelGunAnahtari(stamp):'';
                    if(kayitGunu&&kayitGunu<bugun){
                        deletes[ch.key]=null;
                        return;
                    }
                    if(v.islem!=='puan_kayit_aktarimi'&&!durum.startsWith('puan_')&&!v.puanKayitId)return;
                    rows.push({...v,kategori:v.kategori||kategori,logId:ch.key});
                });
                if(Object.keys(deletes).length)silinecekler.push({kategori,deletes});
            });
            if(silinecekler.length&&firebaseBagli&&navigator.onLine){
                void Promise.all(silinecekler.map(x=>db.ref('arsiv/juriSureOlaylari/'+x.kategori).update(x.deletes)))
                    .catch(err=>console.warn('Önceki gün bildirimleri temizlenemedi:',err));
            }
            rows.sort((a,b)=>adminPuanBildirimZamani(b)-adminPuanBildirimZamani(a));
            adminMerkeziPuanBildirimleriCache=rows;
            adminPuanBildirimPaneliniCiz();
            if(typeof ustGezinmeyiGuncelle==='function')ustGezinmeyiGuncelle();
            return rows;
        }catch(err){
            const host=document.getElementById('adminGlobalPuanBildirimleri');
            if(host)host.innerHTML='<div class="puanlama-bilgi hata">Merkezi jüri bildirimleri okunamadı: '+htmlEscape(err?.message||err)+'</div>';
            console.warn('Merkezi jüri puan bildirimleri okunamadı:',err);
            return [];
        }
    }
    function adminPuanBildirimOkunmamisSayisi(){
        const readAt=Number(localStorage.getItem(ADMIN_PUAN_BILDIRIM_OKUNDU_KEY)||0);
        return adminMerkeziPuanBildirimleriCache.filter(x=>adminPuanBildirimZamani(x)>readAt).length;
    }
    function adminPuanBildirimDurumu(x){
        const d=String(x?.durum||'');
        if(d.startsWith('puanlar_gonderildi')||x?.puanGonderildi===true)return 'success';
        if(d.includes('hata')||d.includes('yetki')||d.includes('kuyruk')||d.includes('dogrulanamadi')||x?.puanGonderildi===false)return 'warning';
        return 'neutral';
    }
    function adminPuanBildirimKartiniHtml(x){
        const s=x.secim||{},durum=String(x.durum||'Gönderim kaydı');
        const stamp=adminPuanBildirimZamani(x);
        const kisi=[x.okul||s.okul||'',x.ogrenci||String(s.ogr||'').split(' (')[0]].filter(Boolean).join(' · ');
        const aciklama=x.hata||x.lastError||(x.puanGonderildi===true?'Puan Firebase’e yazıldı ve doğrulandı.':x.puanKuyrugaAlindi?'Puan gönderim kuyruğunda bekliyor; yönetici kontrolü gerekli.':'Puan gönderim işlemi kaydedildi.');
        return '<article class="bildirim-item bildirim-'+adminPuanBildirimDurumu(x)+'"><div class="bildirim-item-head"><strong>'+
            htmlEscape(x.macEtiketi||x.mac||x.macId||'Maç bilgisi yok')+'</strong><span>'+htmlEscape(durum)+'</span></div>'+
            '<p><b>Öğrenci:</b> '+htmlEscape(kisi||'—')+'</p>'+
            '<small>'+htmlEscape(x.kategori||'')+' · '+htmlEscape(x.juriAd||x.juri||'Jüri bilgisi yok')+' · '+htmlEscape(puanDurumTarihiYaz(stamp))+'</small>'+
            '<p>'+htmlEscape(aciklama)+'</p>'+
            (x.puanVerisi||x.puanlar?puanKriterDetayiHtml({puanlar:x.puanVerisi||x.puanlar}):'')+'</article>';
    }
    function adminPuanBildirimPaneliniCiz(){
        const host=document.getElementById('adminGlobalPuanBildirimleri');if(!host)return;
        const rows=adminMerkeziPuanBildirimleriCache.slice(0,6);
        if(!rows.length){host.innerHTML='<div class="bildirim-empty">Henüz jüri cihazlarından merkezi puan gönderim kaydı gelmedi.</div>';return;}
        host.innerHTML='<div class="bildirim-section-head"><h3>Son jüri işlemleri</h3><span>'+adminMerkeziPuanBildirimleriCache.length+' kayıt</span></div>'+
            rows.map(adminPuanBildirimKartiniHtml).join('')+
            '<button type="button" class="btn" style="margin-top:8px" onclick="bildirimMerkeziniAc()">Tüm bildirimleri gör</button>';
    }
    async function bildirimMerkeziniAc(){
        if(!adminYetkiliMi())return;
        puanGuvenceModaliniAc('Merkezi Bildirimler','<div class="bildirim-empty">Jüri tabletlerinden gelen kayıtlar yükleniyor…</div>');
        const rows=await adminPuanBildirimleriniYukle();
        if(!adminYetkiliMi()||!document.getElementById('puanGuvenceModal'))return;
        const latest=rows.slice(0,60);
        const pending=latest.filter(x=>x.puanGonderildi!==true&&(x.puanKuyrugaAlindi===true||String(x.durum||'').includes('baslatildi')||String(x.durum||'').includes('kuyruk')||String(x.durum||'').includes('hata')));
        const body='<section class="bildirim-summary bildirim-'+(pending.length?'warning':'neutral')+'"><span class="bildirim-summary-icon">'+(pending.length?'!':'i')+'</span><div><strong>'+
            (pending.length?pending.length+' bekleyen / kontrol gerektiren işlem':'Son 60 işlemde bekleyen durum yok')+
            '</strong><p>Son 60 işlem gösteriliyor; iki kategoride toplam '+rows.length+' merkezi jüri kaydı var. Bu merkez yalnızca yönetici oturumunda açılır.</p></div></section>'+
            '<div class="bildirim-section-head"><h3>Son jüri işlemleri</h3><span>'+latest.length+' / '+rows.length+'</span></div>'+
            (latest.length?latest.map(adminPuanBildirimKartiniHtml).join(''):'<div class="bildirim-empty">Henüz merkezi jüri puan bildirimi bulunmuyor.</div>')+
            '<p class="bildirim-disclaimer">Bu panel yönetici oturumu dışında açılmaz. Jüri tabletlerinde merkezi bildirim listesi gösterilmez.</p>';
        puanGuvenceModaliniAc('Merkezi Bildirimler ('+rows.length+')',body);
        try{localStorage.setItem(ADMIN_PUAN_BILDIRIM_OKUNDU_KEY,String(Date.now()));}catch(_){}
        if(typeof ustGezinmeyiGuncelle==='function')ustGezinmeyiGuncelle();
    }

    function puanDurumPaneliniGuncelle(){
        const old=document.getElementById('puanGuvenceBar');
        if(old)old.remove();
        if(typeof ustGezinmeyiGuncelle==='function')ustGezinmeyiGuncelle();
        puanAnaMenuKartiniGuncelle();
    }
    function puanFirebaseDurumuGoster(){
        const els=[...document.querySelectorAll('#puanFirebaseDurumu')];
        if(!adminYetkiliMi()){
            els.forEach(el=>{el.textContent='';el.style.display='none';el.removeAttribute('role');});
            return;
        }
        const pending=Object.values(offlineKuyrukGetir()).filter(x=>x&&x.kayit);
        let durum=puanFirebaseAnlikDurum||puanFirebaseDurumuOku();
        if(pending.length){
            const yetki=pending.some(x=>x.queueStatus==='yetki_hatasi');
            const kapali=pending.some(x=>x.queueStatus==='mac_kapali'||x.queueStatus==='mac_iptal');
            durum={durum:'error',mesaj:yetki
                ?'⚠ Firebase erişim yetkisi puan kaydını reddetti. Puan(lar) bu cihazın kuyruğunda; yönetici bağlantı/yetki ayarını kontrol etmeden gönderildi kabul etmeyin.'
                :kapali
                    ?'⚠ Kuyrukta maç kapalı/iptal olduğu için gönderilemeyen puan var. Bu puanlar Firebase’e aktarılmadı; yöneticiyle kontrol edin.'
                    :'⚠ '+pending.length+' puan Firebase’de henüz doğrulanmadı. Bu cihazın gönderim kuyruğunda bekliyor; bağlantı gelince yeniden denenecek.'};
        }
        for(const el of els){
            if(!durum?.mesaj){el.style.display='none';el.textContent='';continue;}
            el.style.display='block';el.className='puanlama-bilgi'+(durum.durum==='success'?'':' hata');
            el.setAttribute('role',durum.durum==='success'?'status':'alert');el.textContent=durum.mesaj;
        }
        puanDurumPaneliniGuncelle();
    }
    function puanAnaMenuKartiniGuncelle(){
        const host=document.getElementById('anaMenuPuanDurumu');
        if(!adminYetkiliMi()){
            if(host){host.textContent='';host.style.display='none';}
            const count=document.getElementById('anaMenuKuyrukSayisi');if(count)count.textContent='';
            return;
        }
        if(!host)return;
        const pending=Object.values(offlineKuyrukGetir()).filter(x=>x&&x.kayit);
        const durum=puanFirebaseAnlikDurum||puanFirebaseDurumuOku();
        host.textContent=puanDurumOzetMetni();
        host.className='home-puan-summary'+(pending.length?' has-pending':(durum?.durum==='success'?' is-success':''));
        const count=document.getElementById('anaMenuKuyrukSayisi');if(count)count.textContent=String(pending.length);
    }
    let puanGuvenceModalSurum=0;
    let turnuvaBaySecimResolver=null;
    function puanGuvenceModaliniKapat(){
        puanGuvenceModalSurum++;
        if(typeof turnuvaBaySecimResolver==='function'){
            const resolve=turnuvaBaySecimResolver;turnuvaBaySecimResolver=null;resolve(null);
        }
        const el=document.getElementById('puanGuvenceModal');if(el)el.remove();
    }
    function puanGuvenceModaliniAc(baslik,icerik){
        puanGuvenceModaliniKapat();
        const token=++puanGuvenceModalSurum;
        const root=document.createElement('div');root.id='puanGuvenceModal';root.className='puan-guvence-overlay';
        root.innerHTML='<div class="puan-guvence-modal" role="dialog" aria-modal="true" aria-label="'+htmlEscape(baslik)+'">'+
            '<div class="puan-guvence-modal-head"><h2>'+htmlEscape(baslik)+'</h2><button type="button" aria-label="Kapat" onclick="puanGuvenceModaliniKapat()">✕</button></div>'+
            '<div class="puan-guvence-modal-body">'+icerik+'</div></div>';
        root.addEventListener('click',ev=>{if(ev.target===root)puanGuvenceModaliniKapat();});
        document.body.appendChild(root);
        return token;
    }
    function puanKriterDetayiHtml(kayit){
        const p=kayit?.puanlar||{};
        const rows=Array.from({length:13},(_,i)=>{
            const v=p[i]??p[String(i)]??'—';
            return '<div class="puan-guvence-criterion"><span>'+htmlEscape((i+1)+'. '+(krit[i]?.t||'Kriter '+(i+1)))+'</span><b>'+htmlEscape(v)+'</b></div>';
        }).join('');
        const total=Array.from({length:13},(_,i)=>Number(p[i]??p[String(i)]??0)).reduce((a,b)=>a+(Number.isFinite(b)?b:0),0);
        return '<div class="puan-guvence-criteria">'+rows+'</div><div class="puan-guvence-total">Toplam: '+total+'/100</div>';
    }
    function puanKuyrukDurumMetni(item){
        const s=String(item?.queueStatus||'bekliyor');
        const names={gonderim_on_kontrol:'Gönderim ön kontrolünde',bekliyor:'Gönderim bekliyor',
            dogrulama_bekliyor:'Firebase doğrulaması bekliyor',sure_dogrulama_bekliyor:'Süre doğrulaması bekliyor',
            yetki_hatasi:'Firebase yetki hatası',mac_kapali_arsiv_bekliyor:'Maç kapalı; arşiv doğrulaması bekliyor',
            sure_engeli_arsiv_bekliyor:'Süre sınırı nedeniyle resmî puana aktarılmadı'};
        return names[s]||s.replace(/_/g,' ');
    }
    function firebasePuanKaydiEslesiyor(bulut,beklenen){
        if(!bulut||!beklenen)return false;
        const a=bulut.secim||{},b=beklenen.secim||{};
        for(const k of ['macId','clientId'])if(String(bulut[k]||'')!==String(beklenen[k]||''))return false;
        for(const k of ['kategori','juri','juriAd','okul','ogr','taraf','hukOkul','muhOkul'])
            if(String(a[k]||'')!==String(b[k]||''))return false;
        for(let i=0;i<13;i++){
            const x=Number(bulut.puanlar?.[i]??bulut.puanlar?.[String(i)]);
            const y=Number(beklenen.puanlar?.[i]??beklenen.puanlar?.[String(i)]);
            if(!Number.isInteger(x)||x!==y)return false;
        }
        return true;
    }
    async function firebasePuanKaydiniDogrula(ref,beklenen){
        const snap=await ref.once('value');
        const bulut=snap.val();
        return {ok:firebasePuanKaydiEslesiyor(bulut, beklenen),bulut};
    }
    async function juriKoltukYetkiKaydiniArsivle(item,neden){
        if(!item?.kayit||!item?.kategori||!item?.macId||!item?.kayitId)
            throw new Error('Jüri koltuk yetkisi arşivi için maç/kayıt bilgisi eksik.');
        const sec=item.kayit.secim||{};
        const eventKey=[sec.juriOturumId||item.kayit.clientId||'legacy',item.kayit.localUpdatedAt||item.queuedAt||Date.now()].join('|');
        const eventId='e_'+hash32(eventKey,2166136261)+hash32(eventKey,3339675911);
        const ref=db.ref('arsiv/juriPuanYedekleri/'+item.kategori+'/'+item.macId+'/'+item.kayitId+'/yetkiKaybi/'+eventId);
        const arsivKaydi={...item.kayit,reddedildi:true,
            queueStatus:'juri_koltuk_yetkisi_kayboldu',
            reddedilmeNedeni:String(neden||'Jüri koltuğu başka oturuma devredildi.'),
            reddedildiAt:firebase.database.ServerValue.TIMESTAMP,
            yedekAt:firebase.database.ServerValue.TIMESTAMP,
            yedekOlayi:'juri_koltuk_sahipligi_degisimi'};
        await ref.set(arsivKaydi);
        const kontrol=await ref.once('value');
        if(!firebasePuanKaydiEslesiyor(kontrol.val(),item.kayit))
            throw new Error('Jüri koltuk devri puan arşivi geri okunarak doğrulanamadı.');
        await puanAktarimDenetiminiGuncelle(item,{
            durum:'puan_juri_koltuk_yetkisi_kayboldu',hata:String(neden||'Jüri koltuğu devredildi.'),
            puanVerisi:{...(item.kayit.puanlar||{})},puanKayitId:item.kayitId,
            puanGonderildi:false,puanKuyrugaAlindi:true,reddedilenPuanArsivlendi:true
        });
        return true;
    }

    async function puanReddedilenKaydiniArsivle(item,neden,durum='puan_gonderimi_arsivlendi'){
        if(!item?.kayit||!item?.kategori||!item?.macId||!item?.kayitId)
            throw new Error('Reddedilen puan arşivi için maç/kayıt bilgisi eksik.');
        const ref=db.ref(`arsiv/juriPuanYedekleri/${item.kategori}/${item.macId}/${item.kayitId}/reddedilen`);
        const arsivKaydi={...item.kayit,reddedildi:true,reddedilmeNedeni:String(neden||'Resmî puan kaydına alınmadı.'),
            reddedildiAt:firebase.database.ServerValue.TIMESTAMP,
            yedekAt:firebase.database.ServerValue.TIMESTAMP,yedekOlayi:'juri_puani_resmi_disinda_koruma'};
        await ref.set(arsivKaydi);
        const kontrol=await ref.once('value');
        if(!firebasePuanKaydiEslesiyor(kontrol.val(),item.kayit))
            throw new Error('Reddedilen puan arşive yazıldı ancak 13 kriter geri okunarak doğrulanamadı.');
        await puanAktarimDenetiminiGuncelle(item,{
            durum, hata:String(neden||'Puan resmî kayda alınmadı; arşivde korundu.'),
            puanVerisi:{...(item.kayit.puanlar||{})},puanKayitId:item.kayitId,
            puanGonderildi:false,puanKuyrugaAlindi:false,reddedilenPuanArsivlendi:true
        });
        return true;
    }


    function offlineKuyrukKaydet(q) {
        localStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(q));
        networkDurumunuGuncelle();
        puanFirebaseDurumuGoster();
    }

    function aktifJuriAuditKaydiniBul(kategori, macId) {
        try {
            const d=JSON.parse(localStorage.getItem(JURI_SURE_AUDIT_OTURUM_KEY)||'null');
            if(!d?.logId||d.kategori!==kategori||d.macId!==macId)return null;
            return d;
        } catch(_) { return null; }
    }

    async function puanAktarimDenetiminiGuncelle(item, patch) {
        const sec=item?.kayit?.secim||{};
        const kategori=item?.kategori||'ORTAOKUL';
        const temel={
            kategori, macId:item?.macId||'', macEtiketi:item?.kayit?.macEtiketi||item?.kayit?.mac||'',
            okul:sec.okul||'', ogrenci:String(sec.ogr||'').split(' (')[0], taraf:sec.taraf||'',
            juri:sec.juri||'', juriAd:sec.juriAd||'', clientId:item?.kayit?.clientId||'',
            uygulamaSurumu:APP_VERSION
        };
        let logId=item?.auditLogId||'';
        try {
            if(!logId){
                const ref=db.ref(`arsiv/juriSureOlaylari/${kategori}`).push();
                await ref.set({...temel,...patch,islem:'puan_kayit_senkronizasyonu',
                    logId:ref.key,clientAt:Date.now(),createdAt:firebase.database.ServerValue.TIMESTAMP});
                item.auditLogId=ref.key;
                return;
            }
            const localQueue=juriSureAuditKuyruguGetir();
            const pending=localQueue.some(x=>x.kategori===kategori&&x.logId===logId);
            if(pending){
                juriSureAuditGuncellemeKuyrugaAl(kategori,logId,temel,patch);
                await juriSureAuditKuyrugunuGonder();
                return;
            }
            await db.ref(`arsiv/juriSureOlaylari/${kategori}/${logId}`).update({
                ...patch, updatedAt:firebase.database.ServerValue.TIMESTAMP
            });
        } catch(err) {
            console.warn('Puan aktarım denetim kaydı güncellenemedi:',err);
            if(logId){
                try{juriSureAuditGuncellemeKuyrugaAl(kategori,logId,temel,patch);}catch(queueErr){
                    console.warn('Puan aktarım denetimi yerel kuyruğa da alınamadı:',queueErr);
                }
            }
        }
    }

    let offlineKuyrukGonderiliyor=false;
    function puanKuyrukAnahtari(kategori,kayitId){return `${kategori}__${kayitId}`;}
    function puanKuyrukDurumunuGuncelle(kategori,kayitId,patch={}){
        const q=offlineKuyrukGetir(),key=puanKuyrukAnahtari(kategori,kayitId);
        if(!q[key])return false;
        q[key]={...q[key],...patch,sonYerelGuncellemeAt:Date.now()};
        offlineKuyrukKaydet(q);
        return true;
    }
    function puanKuyrugundanSil(kategori,kayitId){
        const q=offlineKuyrukGetir(),key=puanKuyrukAnahtari(kategori,kayitId);
        if(!q[key])return false;
        delete q[key];offlineKuyrukKaydet(q);return true;
    }
    function puaniKuyrugaEkle(item) {
        const q = offlineKuyrukGetir();
        const key = puanKuyrukAnahtari(item.kategori,item.kayitId);
        const onceki=q[key]||{};
        const audit=aktifJuriAuditKaydiniBul(item.kategori,item.macId);
        q[key] = { ...onceki, ...item,
            auditLogId:item.auditLogId||onceki.auditLogId||audit?.logId||'',
            queuedAt: onceki.queuedAt||item.queuedAt||Date.now(),
            queueStatus: item.queueStatus||onceki.queueStatus||'bekliyor' };
        offlineKuyrukKaydet(q);
        puanFirebaseDurumuYaz('queued','⚠ Puan bu cihazda kalıcı gönderim kuyruğuna alındı; Firebase’den geri okunarak doğrulanana kadar resmî kaydedildi sayılmayacak.',{
            kayitId:item.kayitId,macId:item.macId,ogr:item.kayit?.secim?.ogr,juri:item.kayit?.secim?.juri
        });
        return q[key];
    }

    async function offlineKuyruguGonder() {
        if(offlineKuyrukGonderiliyor)return;
        offlineKuyrukGonderiliyor=true;
        let q=null,degisti=false;
        try {
            if (!navigator.onLine || !firebaseBagli) return;
            q = offlineKuyrukGetir();
            const keys = Object.keys(q);
            if (!keys.length) return;
            for (const key of keys) {
                const item = q[key];
                try {
                    if(item.queueStatus==='juri_koltuk_yetkisi_kayboldu')continue;
                    const sahiplik=await juriKoltukKuyrukKaydiniDogrula(item);
                    if(!sahiplik.ok){
                        const neden=sahiplik.reason||'Jüri koltuğu devredilmiş; eski oturum puanı resmî kayda aktarılmadı.';
                        const engelli={...item,queueStatus:'juri_koltuk_yetkisi_kayboldu',lastError:neden};
                        q[key]=engelli;degisti=true;offlineKuyrukKaydet(q);
                        try{await juriKoltukYetkiKaydiniArsivle(engelli,neden);}
                        catch(archiveErr){console.warn('Yetkisi biten jüri kuyruğu arşivlenemedi; cihaz kuyruğunda korundu:',archiveErr);}
                        await puanAktarimDenetiminiGuncelle(engelli,{
                            durum:'puan_juri_koltuk_yetkisi_kayboldu',hata:neden,
                            queueStatus:'juri_koltuk_yetkisi_kayboldu',
                            puanVerisi:{...(item.kayit?.puanlar||{})},puanGonderildi:false,puanKuyrugaAlindi:true
                        });
                        puanFirebaseDurumuYaz('warning',neden+' 13 kriterli puan cihaz kuyruğunda korundu; resmî puan üzerine yazılmadı.',{
                            kayitId:item.kayitId,macId:item.macId,ogr:item.kayit?.secim?.ogr,juri:item.kayit?.secim?.juri
                        });
                        continue;
                    }
                    // Gönderim fonksiyonu ön kontrollerdeyse ikinci worker kayıtla yarışmaz.
                    if(['gonderim_on_kontrol','gonderim_devam_ediyor'].includes(item.queueStatus)){
                        const baslangic=Number(item.gonderimBaslatmaAt||item.queuedAt||Date.now());
                        if(Date.now()-baslangic<120000)continue;
                        q[key].queueStatus='bekliyor';degisti=true;
                    }
                    // Süre/maç engeliyle reddedilen kayıtlar hiçbir durumda resmî puana çevrilmez.
                    if(['mac_kapali_arsiv_bekliyor','sure_engeli_arsiv_bekliyor'].includes(item.queueStatus)){
                        await puanReddedilenKaydiniArsivle(item,item.reddedilmeNedeni||'Puan resmî kayda alınamadı; yönetici incelemesi için arşivlendi.',
                            item.queueStatus==='mac_kapali_arsiv_bekliyor'?'puan_mac_kapali_arsivlendi':'puan_sure_engeli_arsivlendi');
                        delete q[key];degisti=true;continue;
                    }
                    const mSnap = await db.ref(`maclar/${item.kategori}/${item.macId}`).once('value');
                    const m = mSnap.val();
                    if (m && ['kapali','iptal'].includes(m.durum)) {
                        const neden=m.durum==='iptal'?'Maç iptal edildiği için çevrimdışı puan resmî kayda aktarılamadı.':'Maç kapatıldığı için çevrimdışı puan resmî kayda aktarılamadı.';
                        q[key].queueStatus='mac_kapali_arsiv_bekliyor';q[key].officialSendAllowed=false;
                        q[key].reddedilmeNedeni=neden;degisti=true;offlineKuyrukKaydet(q);
                        await puanReddedilenKaydiniArsivle(item,neden,'puan_mac_kapali_arsivlendi');
                        delete q[key];degisti=true;
                        puanFirebaseDurumuYaz('warning',neden+' 13 kriterli kayıt yedek arşive yazıldı ve doğrulandı.',{
                            kayitId:item.kayitId,macId:item.macId,ogr:item.kayit?.secim?.ogr,juri:item.kayit?.secim?.juri
                        });
                        continue;
                    }
                    // Gönderim çevrimdışıyken yapıldıysa, yeniden bağlanma anı değil jüri tıklama anı ölçülür.
                    if(item.queueStatus==='sure_dogrulama_bekliyor')continue;
                    const sec=item.kayit?.secim||{};
                    const timerId=ortakSureKimligi(sec.okul,(sec.ogr||'').split(' (')[0]);
                    const timerSnap=await db.ref('maclar/'+item.kategori+'/'+item.macId+'/konusmaSayaclari/'+timerId).once('value');
                    const timer=timerSnap.val();
                    const bas=Number(timer?.baslangicAt||0);
                    const clickAt=Number(item.puanGondermeAni||item.kayit?.puanGondermeAni||
                        ((Number(item.kayit?.localUpdatedAt||0)+Number(item.serverTimeOffsetAtClick||item.kayit?.serverTimeOffsetAtClick||0)))||
                        item.queuedAt||0);
                    if(!bas||!clickAt||clickAt<bas){
                        const neden='Ortak sayaç veya jüri gönderim anı doğrulanamadı. 13 kriter resmî puana aktarılmadı; yönetici incelemesi için güvenli kuyrukta bekliyor.';
                        q[key].queueStatus='sure_dogrulama_bekliyor';
                        q[key].lastError=neden;degisti=true;offlineKuyrukKaydet(q);
                        try{
                            const base='arsiv/juriPuanYedekleri/'+item.kategori+'/'+item.macId+'/'+item.kayitId;
                            const data={...item.kayit,queueStatus:'sure_dogrulama_bekliyor',beklemeNedeni:neden,
                                yedekAt:firebase.database.ServerValue.TIMESTAMP,yedekOlayi:'juri_puani_sure_dogrulama_bekliyor'};
                            await db.ref(base+'/bekleyen').set(data);
                            await db.ref(base+'/gecmis/'+String(clickAt||Date.now())+'_sure_dogrulama_bekliyor').set(data);
                        }catch(backupErr){
                            q[key].lastError=neden+' · Bulut arşiv hatası: '+String(backupErr?.message||backupErr);
                            offlineKuyrukKaydet(q);
                        }
                        await puanAktarimDenetiminiGuncelle(item,{
                            durum:'puan_sure_dogrulama_bekliyor',hata:q[key].lastError,
                            queueStatus:'sure_dogrulama_bekliyor',puanVerisi:{...(item.kayit?.puanlar||{})},
                            puanGonderildi:false,puanKuyrugaAlindi:true
                        });
                        puanFirebaseDurumuYaz('warning',neden,{
                            kayitId:item.kayitId,macId:item.macId,ogr:item.kayit?.secim?.ogr,juri:item.kayit?.secim?.juri
                        });
                        continue;
                    }
                    if(clickAt>bas+(ORTAK_SURE_LIMIT+ORTAK_PUAN_EK_SURE)*1000){
                        const neden='Jüri puanı, 6 dakika + 1 dakikalık ek gönderim penceresinden sonra girmiş. Resmî puana eklenmedi; 13 kriter arşivlendi.';
                        q[key].queueStatus='sure_engeli_arsiv_bekliyor';
                        q[key].officialSendAllowed=false;
                        q[key].reddedilmeNedeni=neden;degisti=true;offlineKuyrukKaydet(q);
                        await puanReddedilenKaydiniArsivle(item,neden,'puan_sure_engeli_arsivlendi');
                        delete q[key];degisti=true;offlineKuyrukKaydet(q);
                        puanFirebaseDurumuYaz('warning',neden+' 13 kriterli kayıt yedek arşive yazıldı ve doğrulandı.',{
                            kayitId:item.kayitId,macId:item.macId,ogr:item.kayit?.secim?.ogr,juri:item.kayit?.secim?.juri
                        });
                        continue;
                    }
                    const rec = { ...item.kayit, serverSyncedAt: firebase.database.ServerValue.TIMESTAMP, offlineSynced: true };
                    const puanRef=db.ref(`puanlar/${item.kategori}/${item.kayitId}`);
                    // Aynı jüri daha sonra yeni puan gönderdiyse eski kuyruk kaydı yenisini ezemez.
                    const mevcutSnap=await puanRef.once('value');
                    const mevcut=mevcutSnap.val();
                    if(mevcut && Number(mevcut.localUpdatedAt||0)>Number(rec.localUpdatedAt||0)){
                        const kimlikUyumlu=firebasePuanKaydiEslesiyor(mevcut,{...rec,puanlar:mevcut.puanlar});
                        if(!kimlikUyumlu)throw new Error('Firebase’de daha yeni bir kayıt var ancak jüri/öğrenci kimliği eşleşmiyor. Eski kuyruk kaydı güvenlik için aktarılmadı.');
                        await puanAktarimDenetiminiGuncelle(item,{
                            durum:'puanlar_gonderildi_daha_yeni_kayit_korundu',
                            hata:'Kuyruktaki eski puan yerine Firebase’deki daha yeni ve kimliği doğrulanmış jüri kaydı korundu.',
                            puanGonderildi:true,puanKuyrugaAlindi:false,puanKayitDogrulandi:true
                        });
                        delete q[key];degisti=true;
                        puanFirebaseDurumuYaz('success','Kuyruktaki eski puan yerine Firebase’deki daha yeni ve kimliği doğrulanmış kayıt korundu.',{
                            kayitId:item.kayitId,macId:item.macId,ogr:item.kayit?.secim?.ogr,juri:item.kayit?.secim?.juri
                        });
                        continue;
                    }
                    await puanRef.set(rec);
                    const dogrulama=await firebasePuanKaydiniDogrula(puanRef,rec);
                    if(!dogrulama.ok)throw new Error('Firebase kuyruğa alınan puanı geri okuyup doğrulayamadı. Kayıt kuyrukta korunuyor.');
                    let yedekHatasi='';
                    try{
                        const yedekYolu=`arsiv/juriPuanYedekleri/${item.kategori}/${item.macId}/${item.kayitId}`;
                        await db.ref(yedekYolu+'/sonDurum').set({...rec,yedekAt:firebase.database.ServerValue.TIMESTAMP});
                        await db.ref(yedekYolu+'/gecmis/'+String(item.queuedAt||Date.now())).set({...rec,yedekAt:firebase.database.ServerValue.TIMESTAMP,yedekOlayi:'juri_puani_offline_senkronize'});
                    }catch(yedekErr){yedekHatasi=String(yedekErr?.message||yedekErr);console.warn('Offline puan doğrulandı ancak bağımsız arşiv yedeği yazılamadı:',yedekErr);}
                    if(item.taslakYolu)await db.ref(item.taslakYolu).transaction(cur=>{
                        if(!cur)return cur;
                        if(cur.durum==='gonderildi')return cur;
                        const now=Date.now();
                        return {...cur,durum:'gonderildi',tamamlandiAt:now,
                            tamamlananLocalUpdatedAt:Number(cur.localUpdatedAt||0),offlineSenkron:true};
                    },undefined,false).catch(e=>console.warn('Senkronize taslak kapatılamadı:',e));
                    if(item.taslakYerelAnahtari)try{localStorage.removeItem(item.taslakYerelAnahtari);}catch(_){}
                    await puanAktarimDenetiminiGuncelle(item,{
                        durum:'puanlar_gonderildi_offline_senkronize',puanGonderildi:true,
                        puanKuyrugaAlindi:false,puanKayitDogrulandi:true,puanGonderildiClientAt:Date.now(),
                        ...(yedekHatasi?{yedekHatasi,yedekDurumu:'ikincil_yedek_yazilamadi'}:{yedekDurumu:'kaydedildi'})
                    });
                    delete q[key];degisti=true;
                    puanFirebaseDurumuYaz('success','✓ Çevrimdışı kuyruktaki puan Firebase’e aktarıldı ve geri okunarak doğrulandı.',{
                        kayitId:item.kayitId,macId:item.macId,ogr:item.kayit?.secim?.ogr,juri:item.kayit?.secim?.juri
                    });
                } catch (err) {
                    console.warn('Offline kuyruk gönderilemedi:', err);
                    const code = String(err?.code || '').toLowerCase();
                    const arsivSadece=item.officialSendAllowed===false ||
                        ['mac_kapali_arsiv_bekliyor','sure_engeli_arsiv_bekliyor'].includes(item.queueStatus);
                    if(arsivSadece)q[key].queueStatus=item.queueStatus||'reddedilen_arsiv_bekliyor';
                    else if (code.includes('permission')) q[key].queueStatus = 'yetki_hatasi';
                    else if(String(err?.message||'').includes('daha yeni bir kayıt')) q[key].queueStatus='kayit_cakismasi';
                    else q[key].queueStatus = 'dogrulama_bekliyor';
                    q[key].lastError=String(err?.message||err);
                    degisti = true;
                    offlineKuyrukKaydet(q);
                    await puanAktarimDenetiminiGuncelle(item,{
                        durum:arsivSadece?'puan_reddi_arsiv_hatasi':(code.includes('permission')?'puan_kuyruk_yetki_hatasi':'puan_kuyruk_senkron_hatasi'),
                        hata:String(err?.message||err),queueStatus:q[key].queueStatus,
                        puanVerisi:{...(item.kayit?.puanlar||{})},puanGonderildi:false,puanKuyrugaAlindi:true
                    });
                    puanFirebaseDurumuYaz('error','⚠ Kuyruktaki puan Firebase’den doğrulanamadı. Kayıt bu cihazda korunuyor; yönetici kontrolü olmadan gönderildi kabul etmeyin.',{
                        kayitId:item.kayitId,macId:item.macId,ogr:item.kayit?.secim?.ogr,juri:item.kayit?.secim?.juri
                    });
                }
            }
            if (degisti) offlineKuyrukKaydet(q);
            puanFirebaseDurumuGoster();
        } finally {
            if(q&&degisti){try{offlineKuyrukKaydet(q);}catch(e){console.error('Kuyruk son kaydı yazılamadı:',e);}}
            offlineKuyrukGonderiliyor=false;
        }
    }


    function networkDurumunuGuncelle() {
        let el=document.getElementById('systemStatusBadge');
        if(!el){el=document.createElement('div');el.id='systemStatusBadge';el.className='system-status';document.body.appendChild(el);}
        const q=offlineKuyrukGetir(),n=Object.keys(q).length,online=navigator.onLine&&firebaseBagli;
        el.innerHTML='<span class="status-dot '+(online?'online':'offline')+'"></span>'+(online?'Çevrimiçi':'Çevrimdışı')+(n?' · Kuyruk: '+n:'');
        el.title=n?'Firebase’den doğrulanmamış yerel puan kaydı var.':'Yerel gönderim kuyruğu boş; bu, açık puan taslaklarının resmî kayda gönderildiği anlamına gelmez.';
        puanFirebaseDurumuGoster();
    }

    async function ensureMatchExists(kategori, hukOkul, muhOkul) {
        if (!hukOkul || !muhOkul) return null;
        const id = macKimligiOlustur(kategori, hukOkul, muhOkul);
        const ref = db.ref(`maclar/${kategori}/${id}`);
        await ref.transaction(cur => {
            if (cur) return cur; // Mevcut maç ve kesinleşmiş sonuç asla üzerine yazılmaz.
            return { id, kategori, hukOkul, muhOkul, etiket: macEtiketi(hukOkul, muhOkul), durum: 'acik', createdAt: Date.now(), updatedAt: Date.now(), version: 1 };
        });
        return id;
    }

    async function macDurumuGetir(kategori, macId) {
        if (!macId) return { durum:'acik' };
        const s = await db.ref(`maclar/${kategori}/${macId}`).once('value');
        return s.val() || { durum:'acik' };
    }

    function dinleyicileriTemizle() {
        ortakSureTemizle();
        if (aktifJuriListenerRef) { aktifJuriListenerRef.off(); aktifJuriListenerRef = null; }
        if (aktifJuriMacListenerRef) { aktifJuriMacListenerRef.off(); aktifJuriMacListenerRef = null; }
        aktifCanliPanelRefs.forEach(r => { try { r.off(); } catch (_) {} });
        aktifCanliPanelRefs = [];
        if(juriCanliTakipYenileTick){clearInterval(juriCanliTakipYenileTick);juriCanliTakipYenileTick=null;}
        if (aktifTurnuvaRef) { try { aktifTurnuvaRef.off(); } catch (_) {} aktifTurnuvaRef = null; }
    }

    function anaMenu() {
        dinleyicileriTemizle();
        document.getElementById('app').innerHTML = `
            <main class="home-shell">
                <header class="home-head">
                    <div class="home-eyebrow">Iğdır İl Millî Eğitim Müdürlüğü</div>
                    <h1>Münazara Yönetim Sistemi</h1>
                    <p>Jüri değerlendirmesi ve turnuva yönetimi için ayrı çalışma alanları.</p>
                </header>
                <div class="home-grid">
                    <button class="home-link primary" onclick="renderPuanlamaSecim()">
                        <span><span class="home-card-title">📝 Jüri Modülü</span><span class="home-card-desc">Jüri kimliğinizi ve maçı seçin, 13 değerlendirme kriterini şifresiz puanlayın. 6 dakikalık ortak süre ve otomatik taslak kaydı içerir.</span></span>
                        <span class="home-arrow">→</span>
                    </button>
                    <button class="home-link" onclick="sifreliModulKontrol('yonetici')">
                        <span><span class="home-card-title">🔐 Yönetici Modülü</span><span class="home-card-desc">Fikstür, öğrenci listeleri, maç sonuçları, öğrenci süreleri, hükmen kararlar ve özel raporlar.</span></span>
                        <span class="home-arrow">→</span>
                    </button>
                    <button class="home-link" onclick="renderYapayZekaJuri()" style="grid-column:1/-1;border:2px solid #c0392b">
                        <span><span class="home-card-title">🤖 Yapay Zeka Jürisi (Pilot)</span><span class="home-card-desc">Mikrofonlu bilgisayarda açık kalır. Konuşma sayacı başlayınca kaydeder, Gemini ile 13 kritere göre puanlar ve insan jürilerle karşılaştırır. Resmî sonuca etki etmez.</span></span>
                        <span class="home-arrow">→</span>
                    </button>
                </div>
<div class="home-foot"><span>Fikstür ve jüri puanları merkezi Firebase üzerinde tutulur.</span><button onclick="renderHakkinda()">Uygulama Hakkında →</button></div>
            </main>`;
        puanFirebaseDurumuGoster();
    }

    function yoneticiOturumunuKapat() {
        sessionStorage.removeItem('adminGiris');
        sonRaporVerisi=null;
        anaMenu();
    }

    function renderYoneticiMenu() {
        if(!adminYetkiliMi()) return sifreliModulKontrol('yonetici');
        dinleyicileriTemizle();
        document.getElementById('app').innerHTML = `
            <main class="home-shell admin-menu-shell admin-dashboard">
                <header class="home-head admin-dashboard-head">
                    <div>
                        <div class="home-eyebrow">YETKİLİ ALANI</div>
                        <h1>Yönetici Paneli</h1>
                        <p>Turnuva yönetimi, maç planlama, jüri ve puan işlemleri.</p>
                    </div>
                    <div class="admin-dashboard-head-note">Jüri gönderim geçmişi ve bekleyen kayıtlar üst menüdeki 🔔 Bildirimler alanında.</div>
                </header>

                <div class="admin-dashboard-groups">
                    <section class="admin-dashboard-group group-tournament">
                        <header><span class="admin-group-icon">🏆</span><div><h2>Turnuva Planlama</h2><p>Maçların ve resmî takvimin yönetimi</p></div></header>
                        <div class="admin-tool-grid">
                            <button class="admin-tool-card primary" onclick="renderYoneticiCanliPanel()"><span class="admin-tool-icon">🏆</span><span><b>Maç Yönetimi</b><small>Jüri puanlarını izle, sonuçları kesinleştir ve maçları yönet.</small></span><i>→</i></button>
                            <button class="admin-tool-card" onclick="renderTurnuva()"><span class="admin-tool-icon">📅</span><span><b>Fikstür ve Görevlendirmeler</b><small>Maç takvimi, jüri ve öğretmen görevlendirmeleri.</small></span><i>→</i></button>
                        </div>
                    </section>

                    <section class="admin-dashboard-group group-participants">
                        <header><span class="admin-group-icon">👥</span><div><h2>Katılımcı Yönetimi</h2><p>Okullar ve öğrenciler</p></div></header>
                        <div class="admin-tool-grid">
                            <button class="admin-tool-card" onclick="renderOgrenci()"><span class="admin-tool-icon">🏫</span><span><b>Okullar ve Öğrenciler</b><small>Öğrenci kayıtları, ad düzenleme ve Excel aktarma.</small></span><i>→</i></button>
                        </div>
                    </section>

                    <section class="admin-dashboard-group group-results">
                        <header><span class="admin-group-icon">📊</span><div><h2>Puan ve Sonuçlar</h2><p>Değerlendirme ve raporlar</p></div></header>
                        <div class="admin-tool-grid">
                            <button class="admin-tool-card" onclick="showReport()"><span class="admin-tool-icon">📄</span><span><b>Özel Sonuçlar ve Tutanak</b><small>Jüri/öğrenci puanları, Excel ve PDF raporları.</small></span><i>→</i></button>
                        </div>
                    </section>
                </div>

                <div class="admin-dashboard-footer">
                    <button class="btn" style="width:auto;min-width:170px;" onclick="anaMenu()">← Ana Menü</button>
                    <button class="btn admin-exit-button" style="width:auto;min-width:170px;" onclick="yoneticiOturumunuKapat()">🔒 Yönetici Çıkışı</button>
                </div>
            </main>`;
        puanFirebaseDurumuGoster();
        void adminPuanBildirimleriniYukle();
    }

    function renderHakkinda() {
        dinleyicileriTemizle();
        document.getElementById('app').innerHTML = `
            <div class="card" style="text-align:center;">
                <h2>Uygulama Hakkında</h2>
                <div style="font-size:15px; color:var(--text-muted); margin-bottom:20px; line-height:1.6;">
                    Bu yazılım, münazara turnuvalarının jüri değerlendirmelerini, puan tutanaklarını ve eleme ağaçlarını dijital, güvenli ve gerçek zamanlı olarak yönetmek amacıyla geliştirilmiştir.
                </div>
                <div class="about-team-list">
                    <div style="font-size:12px; text-transform:uppercase; color:var(--accent); font-weight:bold; letter-spacing:1px; margin-bottom:12px; text-align:center;">Developed and Written by</div>
                    <div class="about-team-item">💻 Muhammed Fatih TURAN</div>
                    <div class="about-team-item">💻 Ali GENÇ</div>
                    <div class="about-team-item">💻 Sümeyye AZİTİ</div>
                    <div class="about-team-item">💻 Onur GÜLTEKİN</div>
                    <div class="about-team-item">💻 Taylan GÜL</div>
                </div>
                <div style="font-size:13px; color:var(--text-muted); margin-top:15px;">Iğdır Millî Eğitim Müdürlüğü AR-GE Birimi Projesidir.</div>
                <div style="font-size:11px; color:var(--text-muted); margin-top:8px;">Sürüm ${APP_VERSION} · Merkezi maç/turnuva durumu · çevrimdışı puan kuyruğu</div>
                <button class="btn" style="background:#475569; margin-top:25px;" onclick="anaMenu()">← Ana Menüye Dön</button>
            </div>`;
    }

    function sifreliModulKontrol(modulId) {
        if (!adminYetkiliMi() && !adminSifreDogrula('Bu alana erişmek için yetkili şifresini giriniz:')) return;
        if (modulId === 'ogrenci') return renderOgrenci();
        if (modulId === 'turnuva') return renderTurnuva();
        if (modulId === 'canli') return renderYoneticiCanliPanel();
        if (modulId === 'yonetici') return renderYoneticiMenu();
    }

    