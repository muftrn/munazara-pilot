// --- YÖNETİCİ CANLI PANELİ ---
    let yoneticiFiksturMaclari = [];
    let yoneticiResmiFiksturDurumu = null;
    let yoneticiSonPanelVerileri = null;
    let yoneticiMacGorunumu = 'aktif'; // Aktif maçlar tek listede; sonuçlananlar arşivde.
    let yoneticiSonPanelMacSatirlari = [];
    // Resmî sonuç, operasyon maç kaydının durumundan BAĞIMSIZ bir Firebase ağacında tutulur.
    // Bu ekran yalnızca okur: 'AÇIK' kayıtları sessizce kapatmaz, sonuçları değiştirmez.
    function canliResmiMacSonucu(fiksturNo, kategori){
        const no=Number(fiksturNo);
        if(!Number.isInteger(no)||no<=0)return null;
        const v=yoneticiResmiFiksturDurumu?.finalizedMatches?.[no];
        if(!v || (v.kategori && v.kategori!==kategori))return null;
        return v;
    }
    function yoneticiTabloFiltresiniGuncelle(){
        if(yoneticiSonPanelVerileri)canliPaneliCiz(...yoneticiSonPanelVerileri);
    }
    async function yoneticiMaciniHazirla(kategori,macId){
        const ref=db.ref(`maclar/${kategori}/${macId}`);
        let f=yoneticiFiksturMaclari.find(x=>x.id===macId && x.kategori===kategori);
        let s=await ref.once('value');
        let mac=s.val();
        if(!f&&mac?.hukOkul&&mac?.muhOkul){
            f=yoneticiFiksturMaclari.find(x=>x.kategori===kategori&&
                okulCiftiEslesiyor(x.hukOkul,x.muhOkul,mac.hukOkul,mac.muhOkul))||null;
        }
        if((!mac||!mac.hukOkul||!mac.muhOkul||!String(mac.durum||'').trim())&&!f){
            // Liste henüz yüklenmemişse, yalnızca bu eksik kayıt için sabit fikstürü yeniden oku.
            try{
                const liste=await puanlamaFiksturMaclariniOku();
                const raw=liste.find(x=>x.cat===(kategori==='LİSE'?'lise':'ortaokul')&&
                    macKimligiOlustur(kategori,x.team1,x.team2)===macId&&puanlamaGecerliFiksturMaci(x));
                if(raw)f=puanlamaFiksturMacKaydi(raw);
            }catch(err){console.warn('Eksik maç alanları için fikstür yeniden okunamadı:',err);}
        }
        if(!mac){
            if(!f)throw new Error('Bu maçın resmî fikstür bilgisi bulunamadı. Fikstür ekranından kontrol edin.');
            await ensureMatchExists(kategori,f.hukOkul,f.muhOkul);
            s=await ref.once('value');
            mac=s.val();
        }
        if(!mac)throw new Error('Maç kaydı oluşturulamadı.');
        // Eski/eksik Firebase düğümlerinde yalnızca eksik metadata onarılır.
        // Puan, sayaç, toplam süre, sonuç ve mevcut diğer alanlar aynen korunur.
        const durumMetni=String(mac.durum||'').trim();
        const durumNorm=durumMetni.toLocaleLowerCase('tr-TR').replace(/ı/g,'i').replace(/ç/g,'c');
        const durumBilinen=['acik','open','kapali','closed','iptal','cancelled'].includes(durumNorm);
        const durumEksik=!durumMetni;
        const durumDuzeltmeGerekli=durumBilinen&&mac.durum!==(
            ['acik','open'].includes(durumNorm)?'acik':
            ['kapali','closed'].includes(durumNorm)?'kapali':'iptal');
        if((!mac.hukOkul||!mac.muhOkul||durumEksik||durumDuzeltmeGerekli) && f?.hukOkul && f?.muhOkul){
            const repaired=await ref.transaction(cur=>{
                if(!cur)return cur;
                const next={...cur};
                if(!next.hukOkul)next.hukOkul=f.hukOkul;
                if(!next.muhOkul)next.muhOkul=f.muhOkul;
                if(!next.id)next.id=macId;
                if(!next.kategori)next.kategori=kategori;
                if(!next.etiket)next.etiket=macEtiketi(f.hukOkul,f.muhOkul);
                if(!next.fiksturNo)next.fiksturNo=f.fiksturNo||null;
                const raw=String(next.durum||'').trim();
                const norm=raw.toLocaleLowerCase('tr-TR').replace(/ı/g,'i').replace(/ç/g,'c');
                if(!raw){
                    // Durum alanı boşsa, kapanış kanıtı bulunmayan maç açık kabul edilir.
                    // Kapanış işareti/sonucu varsa yanlışlıkla yeniden açma.
                    next.durum=(next.sonuc||next.closedAt)?'kapali':'acik';
                }else if(['acik','open'].includes(norm))next.durum='acik';
                else if(['kapali','closed'].includes(norm))next.durum='kapali';
                else if(['iptal','cancelled'].includes(norm))next.durum='iptal';
                return next;
            },undefined,false);
            mac=repaired.snapshot?.val()||mac;
        }
        if(!mac.hukOkul||!mac.muhOkul)
            throw new Error('Maç kaydında okul bilgisi eksik. Sabit fikstürden güvenli onarım yapılamadı; puan ve süre verileri korunuyor.');
        if(!String(mac.durum||'').trim())
            throw new Error('Maç kaydının durumu eksik ve güvenli biçimde onarılamadı; puan ve süreler korunuyor.');
        return mac;
    }
    function puanAktarimSorunuMu(v) {
        const durum=String(v?.durum||'').toLocaleLowerCase('tr-TR');
        if(durum.startsWith('puanlar_gonderildi')||durum==='basarili'||durum==='uygulandi')return false;
        return durum.includes('engellendi')||durum.includes('hata')||durum.includes('kuyru')||
            durum.includes('dogrulanamadi')||durum.includes('basarisiz')||durum.includes('kayit_cakismasi')||
            durum.includes('gonderim_baslatildi')||durum.includes('aktarim_bekliyor')||durum.includes('arsivlendi');
    }
    function canliPuanAktarimUyarilariniCiz(kayitlar) {
        const host=document.getElementById('puanAktarimSorunlari');
        if(!host)return;
        const birlesik=new Map();
        (kayitlar||[]).forEach((v,i)=>birlesik.set(String(v.kayitId||v.puanKayitId||v.logId||('audit_'+i)),v));
        // Aynı tarayıcıdaki yerel gönderim kuyruğu, bulut günlüğü ulaşmamış olsa da görünür.
        Object.values(offlineKuyrukGetir()).forEach(item=>{
            const sec=item?.kayit?.secim||{},id=String(item?.kayitId||item?.kayit?.kayitId||'');
            const onceki=birlesik.get(id)||{};
            birlesik.set(id,{
                ...onceki,kategori:item.kategori,macId:item.macId,
                macEtiketi:item.kayit?.macEtiketi||item.kayit?.mac||onceki.macEtiketi,
                okul:sec.okul||onceki.okul,ogrenci:String(sec.ogr||'').split(' (')[0]||onceki.ogrenci,
                juri:sec.juri||onceki.juri,taraf:sec.taraf||onceki.taraf,
                durum:'yerel_puan_kuyruk_'+String(item.queueStatus||'bekliyor'),
                hata:item.lastError||onceki.hata,puanVerisi:item.kayit?.puanlar||onceki.puanVerisi,
                kayitId:id,localOnly:true,queueStatus:item.queueStatus,queuedAt:item.queuedAt
            });
        });
        const sorunlar=Array.from(birlesik.values()).filter(puanAktarimSorunuMu)
            .sort((a,b)=>Number(b.updatedAt||b.createdAt||b.clientAt||b.updatedClientAt||0)-
                         Number(a.updatedAt||a.createdAt||a.clientAt||a.updatedClientAt||0));
        if(!sorunlar.length){
            host.className='ops-transfer-ok';
            host.innerHTML='<span>✅ <b>Jüri Puan Aktarımı:</b> Bekleyen veya başarısız puan gönderimi görünmüyor.</span>';
            return;
        }
        host.className='kriter-card ops-transfer-warn';
        const rows=sorunlar.slice(0,12).map(v=>{
            const at=Number(v.queuedAt||v.updatedAt||v.createdAt||v.clientAt||v.updatedClientAt||0);
            const tarih=at?new Date(at).toLocaleString('tr-TR'):'Tarih bekleniyor';
            const durum=String(v.durum||'Kontrol gerekli');
            const aciklama=v.hata||v.puanKuyrukHatasi||v.puanGondermeEngelNedeni||
                (durum.includes('kuyru')?'Puan Firebase’de doğrulanmadı; kuyrukta bekliyor.':'Yönetici kontrolü gerekiyor.');
            const mac=v.macEtiketi||v.macId||'Maç bilgisi yok';
            const kisi=[v.okul,v.ogrenci].filter(Boolean).join(' · ')||'Öğrenci bilgisi yok';
            const ham=v.puanVerisi||v.puanlar||{};
            const puanDizisi=Array.from({length:13},(_,i)=>ham[i]??ham[String(i)]??'—');
            const puanMetni=puanDizisi.every(x=>x==='—')?'—':puanDizisi.join(' / ');
            return '<tr><td style="white-space:nowrap">'+htmlEscape(tarih)+'</td><td>'+htmlEscape(mac)+'</td><td>'+htmlEscape(kisi)+'</td><td>'+htmlEscape(v.juri||v.juriAd||'—')+'</td><td style="font-weight:800;color:#fca5a5">'+htmlEscape(durum)+'</td><td>'+htmlEscape(v.localOnly?'Bu cihaz':'Firebase')+'</td><td style="min-width:230px;white-space:normal">'+htmlEscape(puanMetni)+'</td><td style="min-width:260px;white-space:normal">'+htmlEscape(aciklama)+'</td></tr>';
        }).join('');
        host.innerHTML='<h3 style="margin:0 0 8px;color:#fca5a5;">⚠ Jüri Puan Aktarımı · '+sorunlar.length+' bildirim</h3>'+
            '<div class="puanlama-bilgi hata">Bu kayıtlar resmî puan tablosunda onaylanmış kayıtlar değildir. Arşivlenen ret kayıtları ayrıca saklanır. “Bu cihaz” kaynaklı kayıtlar yalnızca bu tarayıcıdaki yerel kuyruktan okunur; diğer jüri cihazları çevrimdışıyken burada görünemez. Maç sonuçlandırılmadan önce aşağıdaki kayıtları kontrol edin.</div>'+
            '<div style="overflow:auto"><table class="tutanak-table" style="min-width:1250px"><thead><tr><th>Tarih</th><th>Maç</th><th>Okul / Öğrenci</th><th>Jüri</th><th>Durum</th><th>Kaynak</th><th>13 Kriter</th><th>Ayrıntı</th></tr></thead><tbody>'+rows+'</tbody></table></div>'+
            (sorunlar.length>12?'<div class="sure-hint">İlk 12 kayıt gösteriliyor. Ayrıntılar için Jüri / Süre İşlem Günlüğü bölümünü açın.</div>':'');
    }

    function renderYoneticiCanliPanel() {
        if(!adminYetkiliMi())return alert('Yönetici yetkisi gerekiyor.');
        yoneticiMacGorunumu='aktif';
        yoneticiFiksturMaclari=[];
        yoneticiResmiFiksturDurumu=null;
        dinleyicileriTemizle();
        document.getElementById('app').innerHTML = `
            <main class="page-shell ops-page">
                <header class="page-head-bar">
                    <div>
                        <div class="home-eyebrow">CANLI OPERASYON</div>
                        <h1>Maç Yönetimi</h1>
                        <p>Jüri puanlarını izleyin, sonuçları kesinleştirin ve maç kayıtlarını yönetin.</p>
                    </div>
                    <div class="page-head-actions">
                        <div class="seg-tabs" role="group" aria-label="Kategori seçimi">
                            <button class="seg-tab ${secimler.kategori==='ORTAOKUL'?'is-active':''}" onclick="katSec(this,'ORTAOKUL','canli')">ORTAOKUL</button>
                            <button class="seg-tab ${secimler.kategori==='LİSE'?'is-active':''}" onclick="katSec(this,'LİSE','canli')">LİSE</button>
                        </div>
                    </div>
                </header>

                <div id="liveMetrics" class="admin-summary-grid"></div>
                <div id="puanAktarimSorunlari" class="ops-transfer-ok">Jüri puan aktarım durumu kontrol ediliyor…</div>

                <section class="ops-panel">
                    <div class="ops-toolbar no-print">
                        <div class="seg-tabs" role="tablist" aria-label="Maç görünümü">
                            <button id="liveViewAktif" class="seg-tab is-active" onclick="yoneticiMacGorunumuSec('aktif')">Aktif Maçlar</button>
                            <button id="liveViewArsiv" class="seg-tab" onclick="yoneticiMacGorunumuSec('arsiv')">Arşiv</button>
                        </div>
                        <div class="ops-search-group">
                            <input id="liveMatchSearch" class="directory-search" placeholder="Maç no veya okul ara..." oninput="yoneticiTabloFiltresiniGuncelle()" aria-label="Maç ara">
                            <label class="ops-check-pill"><input id="iptalGoster" type="checkbox" onchange="yoneticiTabloFiltresiniGuncelle()">İptal edilenler</label>
                        </div>
                    </div>
                    <div class="ops-note">3/3 jüri tamamlandığında ön sonuç jüri ekranında görünür; maçı kapatmak ve fikstüre işlemek için <b>Sonucu Kesinleştir</b>’i kullanın.</div>
                    <div id="liveMatches" class="ops-table-wrap">Yükleniyor...</div>
                </section>

                <div id="sureModalHost" class="no-print"></div>

                <footer class="page-footer-bar no-print">
                    <div class="page-footer-group">
                        <button class="btn-secondary-inline" onclick="renderYoneticiMenu()">← Yönetici Paneli</button>
                        <button class="btn-secondary-inline" onclick="anaMenu()">← Ana Menü</button>
                    </div>
                    <div class="page-footer-group">
                        <button class="btn-pill-action" onclick="yedekJsonIndir()">⬇ JSON Yedek</button>
                        <button class="btn-pill-action is-green" onclick="firebaseArsivYedegiAl(false)">☁ Bulut Yedek</button>
                    </div>
                </footer>
            </main>`;
        let skorlar=[], maclar={}, okullar={};
        const render=()=>{yoneticiSonPanelVerileri=[skorlar,maclar,okullar];canliPaneliCiz(skorlar,maclar,okullar);};
        const pRef=db.ref('puanlar/'+secimler.kategori); pRef.on('value',s=>{skorlar=snapshotKayitlariniTekillestir(s);render();}); aktifCanliPanelRefs.push(pRef);
        const mRef=db.ref('maclar/'+secimler.kategori); mRef.on('value',s=>{maclar={};s.forEach(c=>maclar[c.key]=c.val());render();}); aktifCanliPanelRefs.push(mRef);
        const oRef=db.ref('okullar/'+secimler.kategori); oRef.on('value',s=>{okullar={};s.forEach(c=>{okullar[c.key]=[];c.forEach(x=>okullar[c.key].push(String(x.val())));});render();}); aktifCanliPanelRefs.push(oRef);
        // Üst tur eşleşmeleri Firebase galipleri değiştiğinde canlı yenilenir.
        // Böylece yönetici panelini kapatıp açmaya gerek kalmaz.
        const currentKat=secimler.kategori;
        const aktarimAuditRef=db.ref(`arsiv/juriSureOlaylari/${currentKat}`).limitToLast(200);
        aktarimAuditRef.on('value',snap=>{
            if(secimler.kategori!==currentKat||!document.getElementById('puanAktarimSorunlari'))return;
            const kayitlar=[];snap.forEach(ch=>kayitlar.push({...ch.val(),logId:ch.key}));
            canliPuanAktarimUyarilariniCiz(kayitlar);
        },err=>{
            const host=document.getElementById('puanAktarimSorunlari');
            if(host)host.innerHTML='<h3 style="margin:0;color:#fca5a5;">⚠ Puan aktarım denetimi okunamadı</h3><div class="puanlama-bilgi hata">'+htmlEscape(err?.message||err)+'</div>';
        });
        aktifCanliPanelRefs.push(aktarimAuditRef);
        let sonYukleme=0;
        const canliEslesmeYenile=()=>{
            const surum=++sonYukleme;
            void puanlamaFiksturMaclariniOku().then(liste=>{
                if(surum!==sonYukleme||!document.getElementById('liveMatches')||secimler.kategori!==currentKat)return;
                yoneticiFiksturMaclari=liste.filter(x=>x.cat===(currentKat==='LİSE'?'lise':'ortaokul')&&puanlamaGecerliFiksturMaci(x))
                    .map(x=>puanlamaFiksturMacKaydi(x));
                render();
            }).catch(err=>{
                if(surum!==sonYukleme)return;
                const host=document.getElementById('liveMatches');
                if(host && !document.getElementById('fiksturCanliHata'))host.insertAdjacentHTML('beforebegin',`<div id="fiksturCanliHata" class="puanlama-bilgi hata">Fikstür okunamadı; yenilemek gerekebilir: ${htmlEscape(err.message||err)}</div>`);
            });
        };
        canliEslesmeYenile();
        const fRef=db.ref('fikstur/tekSalon_2026_2027');
        // İframe de aynı anlık veriyi okuduğundan kısa gecikme ilk değer yarışını önler.
        fRef.on('value',snapshot=>{
            if(secimler.kategori!==currentKat || !document.getElementById('liveMatches'))return;
            yoneticiResmiFiksturDurumu=snapshot.val()||{};
            render();
            setTimeout(()=>{if(document.getElementById('liveMatches')&&secimler.kategori===currentKat)canliEslesmeYenile();},350);
        });
        aktifCanliPanelRefs.push(fRef);
    }

    function skorEslesmeAnahtari(ad) {
        return puanMetniNormalize(ad).replace(/\s+/g, ' ').toLocaleLowerCase('tr-TR');
    }

    function okulCiftiEslesiyor(a,b,c,d) {
        const aa=skorEslesmeAnahtari(a), bb=skorEslesmeAnahtari(b);
        const cc=skorEslesmeAnahtari(c), dd=skorEslesmeAnahtari(d);
        return !!aa && !!bb && ((aa===cc && bb===dd) || (aa===dd && bb===cc));
    }

    // Konuşma süreleri modülü js/35-sure.js dosyasına ayrılmıştır.

    function macTamamlamaOzeti(kayitlar, macId, m, okullar) {
        const secimlerMac=kayitlar.filter(v=>puanKaydiBuMacaAitMi(v,macId,m,m.kategori||secimler.kategori));
        // Skor okul etiketi fikstürden farklı yazılmışsa aynı maçın TARAF kaydı
        // öğrenciyi doğru eşler. Farklı maç ve karşı tarafa puan taşınmaz.
        const key=(taraf,ogr)=>`${taraf}|${skorEslesmeAnahtari(ogr)}`;
        const gruplar=new Map();
        for (const v of secimlerMac) {
            const s=v.secim||{};
            const taraf=puanKaydiTarafiniBul(v,m);
            if(!taraf)continue;
            const k=key(taraf,macOgrenciAdiniCoz(m,(s.ogr||'').split(' (')[0]));
            if(!gruplar.has(k)) gruplar.set(k,new Map());
            gruplar.get(k).set(juriPuanlayiciKimligi(s),v);
        }
        const beklenen=[];
        const sorunlar=[];
        const secilenKaynaklar=[];
        for (const [taraf,okul] of [['huk',m.hukOkul],['muh',m.muhOkul]]) {
            // Bu maçın katılımcıları, bu maça ait jüri puan kayıtlarından otomatik belirlenir.
            // Okulun güncel ana listesindeki sonradan ekleme/silme veya okul adı kısaltması
            // geçmiş maçın puanlarını geçersiz kılamaz.
            const puanlanan=[...new Map(secimlerMac.filter(v=>puanKaydiTarafiniBul(v,m)===taraf)
                .map(v=>{
                    const ad=macOgrenciAdiniCoz(m,(v.secim?.ogr||'').split(' (')[0].trim());
                    return [skorEslesmeAnahtari(ad),ad];
                }).filter(([k,ad])=>k&&ad)).values()];
            if(puanlanan.length!==3)
                sorunlar.push(okul+': Bu maçta puan kaydı bulunan '+puanlanan.length+' farklı öğrenci var; her takım için 3 konuşmacı bekleniyor.');
            for(const ogr of puanlanan)beklenen.push({okul,ogr,key:key(taraf,ogr)});
        }        if(secilenKaynaklar[0]&&secilenKaynaklar[0]===secilenKaynaklar[1])
            sorunlar.push('İki takım aynı öğrenci kadrosuna eşleştirilemez; manuel doğrulama gerekli.');
        if(!m.hukOkul||!m.muhOkul)sorunlar.push('İki okul tanımlı değil.');
        const expectedKeys=new Set();
        for(const e of beklenen) {
            if(expectedKeys.has(e.key)) sorunlar.push(`Öğrenci ismi aynı okulda yineleniyor: ${e.ogr}`);
            expectedKeys.add(e.key);
        }
        const eksikler=new Set();
        let tam=0;
        const toplamlar={[m.hukOkul]:0,[m.muhOkul]:0};
        for (const e of beklenen) {
            const j=gruplar.get(e.key) || new Map();
            if(j.size!==3){
                const fark=3-j.size;
                const durum=fark>0?'eksik '+fark+' ayrı jüri değerlendirmesi':'beklenenden fazla ('+j.size+') ayrı jüri değerlendirmesi';
                sorunlar.push(e.okul+' / '+e.ogr+': '+durum+'.');
                eksikler.add(durum);
                continue;
            }
            let good=true;
            for(const [kimlik,v] of j) {
                if(!BEKLENEN_JURILER.includes(v?.secim?.juri)){
                    good=false;sorunlar.push(e.okul+' / '+e.ogr+': geçersiz jüri koltuğu.');
                }
                if(!krit.every((k,i)=>{const p=Number(v?.puanlar?.[i]??v?.puanlar?.[String(i)]);return Number.isInteger(p)&&p>=1&&p<=k.m;})) {
                    good=false;sorunlar.push(e.okul+' / '+e.ogr+': '+(v?.secim?.juriAd||v?.secim?.juri||kimlik)+' puanları eksik veya geçersiz.');
                } else toplamlar[e.okul] += puanToplami(v);
            }
            if(good)tam++;
        }
        for(const [k,j] of gruplar) {
            if(!expectedKeys.has(k)) sorunlar.push(`Kayıtlı öğrenci listesinde olmayan puan kaydı: ${k}`);
            for(const v of j.values()) if(!BEKLENEN_JURILER.includes(v?.secim?.juri)) sorunlar.push('Geçersiz jüri koltuğu: '+(v?.secim?.juri||'—'));
        }
        // Kadro kayıtları henüz bağlanmamış olsa da gerçekten puanlanan
        // öğrencilerin jüri durumu yöneticiden gizlenmez (0/0 yerine açıklamalı).
        const skorlanan=[...gruplar.values()];
        const skorlananTam=skorlanan.filter(j=>j.size===3).length;
        const ready=beklenen.length>0 && sorunlar.length===0;
        return {ready,toplamlar,tam,eksik:beklenen.length-tam,total:beklenen.length,
            kayitliOgrenci:skorlanan.length,kayitliTam:skorlananTam,
            eksikRoller:[...eksikler],sorunlar};
    }

    // 3/3 jüri eksikken de Firebase'e kaydedilen puanlar yöneticiye görünmeli.
    // Bu ara toplam RESMÎ sonuç değildir; kesinleştirme 3/3 kontrolü eskisi gibi kalır.
    function kayitliJuriPuanlariniTopla(kayitlar,macId,m){
        const top={huk:0,muh:0,sayi:0};
        for(const v of kayitlar){
            if(!puanKaydiBuMacaAitMi(v,macId,m,m.kategori||secimler.kategori))continue;
            const taraf=puanKaydiTarafiniBul(v,m);
            if(!taraf)continue;
            const valid=krit.every((k,i)=>{
                const p=Number(v.puanlar?.[i]??v.puanlar?.[String(i)]);
                return Number.isInteger(p)&&p>=1&&p<=k.m;
            });
            if(!valid)continue;
            top[taraf]+=puanToplami(v);
            top.sayi++;
        }
        return top;
    }

    // Yönetici: resmî fikstürde yanlış seçilmiş galibi tek maç için düzeltir.
    // Tüm turnuvayı yeniden kurmaz ve jüri puanlarını silmez.
    async function yoneticiResmiGalibiDuzelt(kategori,macId){
      if(!adminYetkiliMi())return alert('Yönetici yetkisi gerekiyor.');
      const lock=`galip-duzelt:${kategori}:${macId}`;
      if(aktifSonucIslemleri.has(lock))return;
      aktifSonucIslemleri.add(lock);
      try{
        const macRef=db.ref(`maclar/${kategori}/${macId}`);
        const [mSnap,fSnap,tSnap]=await Promise.all([
          macRef.once('value'),db.ref('fikstur/tekSalon_2026_2027').once('value'),turnuvaRef(kategori).once('value')
        ]);
        const m=mSnap.val();
        if(!m||!m.hukOkul||!m.muhOkul)throw new Error('Maç kaydı veya okul adları bulunamadı.');
        const fixture=await fiksturEslesmesiniBul(kategori,m.hukOkul,m.muhOkul);
        const f=fSnap.val()||{};
        const finalized=f.finalizedMatches?.[fixture.no];
        if(finalized?.macId && finalized.macId!==macId)throw new Error('Bu resmî maç numarası başka bir maç kaydına bağlı. İşlem durduruldu.');
        const eskiGalip=f.winners?.[fixture.no]||finalized?.kazanan||m.sonuc?.kazanan||'';
        if(![m.hukOkul,m.muhOkul].some(x=>skorEslesmeAnahtari(x)===skorEslesmeAnahtari(eskiGalip)))
          throw new Error('Kayıtlı galip bu maçın iki okulundan biri değil. Otomatik düzeltme güvenli değil.');
        const secim=prompt(`YALNIZCA BU MAÇIN GALİBİNİ DÜZELT\n\n#${fixture.no} · ${m.hukOkul} / ${m.muhOkul}\nMevcut galip: ${eskiGalip}\n\n1 = ${m.hukOkul}\n2 = ${m.muhOkul}\n\nDoğru okulun numarasını yazın:`);
        if(secim===null)return;
        const yeniGalip=secim.trim()==='1'?m.hukOkul:secim.trim()==='2'?m.muhOkul:'';
        if(!yeniGalip)throw new Error('Yalnızca 1 veya 2 girin.');
        if(skorEslesmeAnahtari(yeniGalip)===skorEslesmeAnahtari(eskiGalip))return alert('Bu okul zaten galip kayıtlı; değişiklik yapılmadı.');
        const state=tSnap.val()||{};
        let kaynakTur=null, kaynakMac=null, sonrakiTur=null, sonrakiMac=null, treeHasRounds=!!state.rounds;
        if(treeHasRounds){
          for(const [rk,rr] of Object.entries(state.rounds||{}))for(const [mk,entry] of Object.entries(rr.matches||{})){
            if(entry.team2!=='BYE'&&okulCiftiEslesiyor(entry.team1,entry.team2,m.hukOkul,m.muhOkul)){kaynakTur=Number(String(rk).replace('r',''));kaynakMac=mk;}
          }
          const next= kaynakTur!==null ? state.rounds['r'+(kaynakTur+1)] : null;
          if(next){
            const matches=Object.entries(next.matches||{}).filter(([mk,e])=>[e.team1,e.team2].some(n=>skorEslesmeAnahtari(n)===skorEslesmeAnahtari(eskiGalip)));
            const duplicate=Object.values(next.matches||{}).some(e=>[e.team1,e.team2].some(n=>skorEslesmeAnahtari(n)===skorEslesmeAnahtari(yeniGalip)));
            if(matches.length!==1)throw new Error('Sonraki turda eski galibin bulunduğu tek bir eşleşme bulunamadı. Hiçbir kayıt değiştirilmedi.');
            if(duplicate)throw new Error('Doğru okul sonraki turda zaten kayıtlı. Çift kayıt oluşmaması için işlem durduruldu.');
            sonrakiTur=kaynakTur+1;sonrakiMac=matches[0][0];
          }
        }
        if(!confirm(`GALİBİ DÜZELTME ONAYI\n\nMaç #${fixture.no}\nEski galip: ${eskiGalip}\nYeni galip: ${yeniGalip}\n\nJüri puanları korunacak. Turnuva yeniden kurulmayacak. Diğer maçlara dokunulmayacak. Devam edilsin mi?`))return;
        // Denetim için önce eski değerlerin yedeğini al.
        await db.ref(`arsiv/galipDuzeltme/${kategori}/${Date.now()}_${fixture.no}`).set({macId,fixtureNo:fixture.no,eskiGalip,yeniGalip,macKaydi:m,eskiFikstur:f,eskiTurnuva:state,createdAt:Date.now()});
        const fr=await db.ref('fikstur/tekSalon_2026_2027').transaction(cur=>{
          if(!cur)return;
          const now=cur.finalizedMatches?.[fixture.no];
          if(now?.macId&&now.macId!==macId)return;
          if(cur.noWinnerMatches?.[fixture.no])return;
          const win=cur.winners?.[fixture.no];
          if(win&&skorEslesmeAnahtari(win)!==skorEslesmeAnahtari(eskiGalip))return;
          cur.winners=cur.winners||{};cur.winnerSources=cur.winnerSources||{};cur.finalizedMatches=cur.finalizedMatches||{};
          cur.winners[fixture.no]=yeniGalip;
          cur.winnerSources[fixture.no]={source:'yonetici_galip_duzeltme',updatedAt:Date.now(),macId};
          cur.finalizedMatches[fixture.no]={...(now||{}),macId,kategori,kazanan:yeniGalip,duzeltilenEskiGalip:eskiGalip,yontem:(now?.yontem||m.sonuc?.yontem||'puan'),updatedAt:Date.now(),closedAt:now?.closedAt||Date.now()};
          cur.updatedAt=Date.now();cur.sonIslem='yoneticiTekMacGalipDuzeltme';return cur;
        },undefined,false);
        if(!fr.committed)throw new Error('Resmî fikstür güncellemesi çakıştı. Güncel ekranı yenileyip tekrar kontrol edin.');
        const mr=await macRef.transaction(cur=>{
          if(!cur)return;
          if(cur.hukOkul!==m.hukOkul||cur.muhOkul!==m.muhOkul)return;
          cur.sonuc=cur.sonuc||{};cur.sonuc.kazanan=yeniGalip;cur.sonuc.maglup=skorEslesmeAnahtari(yeniGalip)===skorEslesmeAnahtari(cur.hukOkul)?cur.muhOkul:cur.hukOkul;
          cur.sonuc.yoneticiGalipDuzeltmesi={eskiGalip,yeniGalip,updatedAt:Date.now()};cur.sonuc.senkronDurum='tamam';cur.updatedAt=Date.now();cur.version=(cur.version||0)+1;return cur;
        },undefined,false);
        if(!mr.committed)throw new Error('Resmî fikstür güncellendi ancak maç kaydı eşitlenemedi. Yedek arşivde; ekranı yenileyip kontrol edin.');
        if(treeHasRounds){
          const tr=await turnuvaRef(kategori).transaction(cur=>{
            if(!cur?.rounds)return cur;
            cur.fiksturSonuclari=cur.fiksturSonuclari||{};
            const old=cur.fiksturSonuclari[fixture.no]||{};
            cur.fiksturSonuclari[fixture.no]={...old,macNo:fixture.no,macId,galip:yeniGalip,okul1:fixture.team1,okul2:fixture.team2,updatedAt:Date.now(),duzeltilenEskiGalip:eskiGalip};
            if(kaynakTur!==null&&cur.rounds['r'+kaynakTur]?.matches?.[kaynakMac]){
              const entry=cur.rounds['r'+kaynakTur].matches[kaynakMac];entry.winner=yeniGalip;entry.provisionalWinner=yeniGalip;entry.updatedAt=Date.now();
            }
            if(sonrakiTur!==null&&cur.rounds['r'+sonrakiTur]?.matches?.[sonrakiMac]){
              const entry=cur.rounds['r'+sonrakiTur].matches[sonrakiMac];
              if(skorEslesmeAnahtari(entry.team1)===skorEslesmeAnahtari(eskiGalip))entry.team1=yeniGalip;
              else if(skorEslesmeAnahtari(entry.team2)===skorEslesmeAnahtari(eskiGalip))entry.team2=yeniGalip;
              else return;
              // Bu maçın puanları/galibi yeni takımla yeniden değerlendirilmelidir.
              entry.score1=null;entry.score2=null;entry.winner='';entry.provisionalWinner='';entry.status='open';entry.updatedAt=Date.now();
            }
            cur.revision=(cur.revision||0)+1;cur.updatedAt=Date.now();cur.sonIslem='yoneticiTekMacGalipDuzeltme';return cur;
          },undefined,false);
          if(!tr.committed)throw new Error('Fikstür ve maç kaydı düzeltildi ancak merkezî ağaç güncellenemedi. Yedek arşivden kontrol edin.');
        }
        alert(`Galip düzeltildi.\n\nEski: ${eskiGalip}\nYeni: ${yeniGalip}\n\nJüri puanları korunmuştur. Diğer eşleşmeler yeniden kurulmadı.`);
        if(typeof yoneticiCanliPaneliYenile==='function')yoneticiCanliPaneliYenile();
      }catch(err){alert('Galip düzeltilemedi: '+(err?.message||err));}
      finally{aktifSonucIslemleri.delete(lock);}
    }

    function yoneticiMacArsivdeMi(row){
        const m=row?.m||{};
        return m.arsivlendi===true || !!row?.resmiSonuc ||
            (m.durum==='kapali' && !!m.sonuc);
    }

    function yoneticiMacSiralamaZamani(row){
        const key=raporFiksturTarihAnahtari(row?.m?.fiksturTarih||row?.m?.tarih||'');
        if(!key)return Number.MAX_SAFE_INTEGER;
        const [y,mo,d]=key.split('-').map(Number);
        const date=new Date(y,mo-1,d);
        const time=String(row?.m?.fiksturSaat||'').match(/(\d{1,2}):(\d{2})/);
        const minutes=time?Number(time[1])*60+Number(time[2]):1439;
        return date.getTime()+minutes*60000;
    }
    function yoneticiMacGorunumuSec(gorunum){
        if(!['aktif','arsiv'].includes(gorunum))return;
        yoneticiMacGorunumu=gorunum;
        if(yoneticiSonPanelVerileri)canliPaneliCiz(...yoneticiSonPanelVerileri);
    }

    function canliPaneliCiz(skorlar,maclar,okullar) {
        const inferred={...maclar};
        for(const f of yoneticiFiksturMaclari){
            if(inferred[f.id]){
                inferred[f.id]={...f,...inferred[f.id],id:f.id,kategori:f.kategori,
                    fiksturNo:inferred[f.id].fiksturNo||f.fiksturNo,
                    fiksturTarih:f.fiksturTarih||inferred[f.id].fiksturTarih||'',
                    fiksturSaat:f.fiksturSaat||inferred[f.id].fiksturSaat||''};
                continue;
            }
            const samePair=Object.entries(inferred).filter(([id,x])=>id!==f.id&&x?.hukOkul&&x?.muhOkul&&
                okulCiftiEslesiyor(x.hukOkul,x.muhOkul,f.hukOkul,f.muhOkul));
            if(samePair.length===1){
                const [oldId,old]=samePair[0];
                inferred[oldId]={...f,...old,id:oldId,kategori:f.kategori,
                    fiksturNo:old.fiksturNo||f.fiksturNo,
                    fiksturTarih:f.fiksturTarih||old.fiksturTarih||'',
                    fiksturSaat:f.fiksturSaat||old.fiksturSaat||''};
            }else inferred[f.id]={...f,_sanal:true};
        }
        skorlar.forEach(v=>{
            const id=kayitMacId(v);
            if(inferred[id])return;
            const pairMatches=Object.entries(inferred).filter(([key,m])=>
                puanKaydiBuMacaAitMi(v,key,m,secimler.kategori));
            if(pairMatches.length===1)return;
            inferred[id]={id,etiket:kayitMacEtiketi(v),hukOkul:v.secim?.hukOkul||'',muhOkul:v.secim?.muhOkul||'',kategori:v.secim?.kategori||v.kategori||secimler.kategori,durum:'acik'};
        });
        const rows=[];
        Object.entries(inferred).forEach(([id,m])=>{
            const takimMetni=[m?.hukOkul,m?.muhOkul].filter(Boolean).join(' ').toLocaleLowerCase('tr-TR');
            if(m?.isPending || !m?.hukOkul || !m?.muhOkul ||
               /maç\s+galibi|tur\s+galibi|kura\s+beklen|belirlenecek|canlı\s+kura|protokol/.test(takimMetni) ||
               [m.hukOkul,m.muhOkul].some(x=>['boş','bay'].includes(fiksturIstisnaNorm(x))))return;
            const g=macTamamlamaOzeti(skorlar,id,m,okullar);
            const huk=Number(g.toplamlar[m.hukOkul]||0),muh=Number(g.toplamlar[m.muhOkul]||0);
            const otomatikSure=otomatikSureleriDerle(m);
            const sure=m.sureEsitlik?.kaynak==='otomatik'
                ?(otomatikSure.tamamlandi?m.sureEsitlik:null)
                :(m.sureEsitlik||(otomatikSure.tamamlandi
                    ?{hukSaniye:otomatikSure.toplam.huk,muhSaniye:otomatikSure.toplam.muh,ogrenciler:otomatikSure.ogrenciler,kaynak:'otomatik'}
                    :null));
            const hamPuan=kayitliJuriPuanlariniTopla(skorlar,id,m);
            const resmiSonuc=canliResmiMacSonucu(m.fiksturNo||m.sonuc?.macNo,secimler.kategori);
            const geciciSonuc=macGeciciSonucDurumunuHesapla(secimler.kategori,id,m,g,yoneticiResmiFiksturDurumu,m.fiksturNo||m.sonuc?.macNo);
            let durumText='Jüri eksik';
            if(m.durum==='iptal')durumText='İptal edildi · fikstür kaydı korunur';
            else if(m.durum==='kapali'&&m.sonuc?.yontem==='cift_eleme')durumText='⛔ İKİ OKUL ELENDİ · Galip yok · Üst tur düzenlenmeli';
            else if(m.sonuc?.kazanan&&m.durum==='kapali')durumText=`${m.sonuc.yoneticiIstisnasi?'YÖNETİCİ ONAYLI · ':m.sonuc.yontem==='hukmen'?'HÜKMEN · ':''}Galip: ${m.sonuc.kazanan}`;
            else if(resmiSonuc && m.durum!=='iptal')durumText=`✅ FİKSTÜRDE KESİNLEŞTİ · ${resmiSonuc.kazanan?'Galip: '+resmiSonuc.kazanan:'Galip yok'} · Arşivde`;
            else if(m.isPending || [m.hukOkul,m.muhOkul].some(n=>fiksturIstisnaNorm(n)==='boş'))durumText='⏳ RAKİP BEKLENİYOR · Maç ayrıldı, galip yok';
            else if(g.ready&&geciciSonuc.ready)durumText=`🟡 AÇIKLANABİLİR SONUÇ · Galip: ${geciciSonuc.kazanan}`;
            else if(g.ready)durumText=`Puanlar tamam · ${geciciSonuc.mesaj}`;
            rows.push({id,m,...g,huk,muh,hamPuan,resmiSonuc,geciciSonuc,durumText});
        });
        rows.sort((a,b)=>Number(a.m.fiksturNo||99999)-Number(b.m.fiksturNo||99999)||(a.m.etiket||'').localeCompare(b.m.etiket||'','tr'));
        yoneticiSonPanelMacSatirlari=rows;
        const metrics=document.getElementById('liveMetrics');
        if(metrics){
            const noListesi=[...new Set(yoneticiFiksturMaclari.map(m=>Number(m.fiksturNo)).filter(n=>Number.isInteger(n)&&n>0))];
            const kesinlesen=noListesi.filter(no=>!!canliResmiMacSonucu(no,secimler.kategori)).length;
            const bekleyen=noListesi.length-kesinlesen;
            const tamMac=rows.filter(r=>r.ready).length;
            const q=Object.keys(offlineKuyrukGetir()).length;
            metrics.innerHTML=`<div class="admin-metric"><span>Resmî Fikstür Maçı</span><strong>${noListesi.length||'—'}</strong></div><div class="admin-metric"><span>Resmî Sonuç (Kesin / Bekleyen)</span><strong>${yoneticiResmiFiksturDurumu?kesinlesen+'/'+bekleyen:'Yükleniyor'}</strong></div><div class="admin-metric"><span>Jürisi Tam Maç</span><strong>${tamMac}</strong></div><div class="admin-metric"><span>Bu Cihaz Kuyruğu</span><strong>${q}</strong></div>`;
        }
        const div=document.getElementById('liveMatches');if(!div)return;
        const arsivdekiler=rows.filter(yoneticiMacArsivdeMi);
        const aktifler=rows.filter(r=>!yoneticiMacArsivdeMi(r));
        const gorunen=yoneticiMacGorunumu==='arsiv'?[...arsivdekiler]:[...aktifler];
        gorunen.sort((a,b)=>yoneticiMacSiralamaZamani(a)-yoneticiMacSiralamaZamani(b)||
            Number(a.m.fiksturNo||99999)-Number(b.m.fiksturNo||99999));

        const search=skorEslesmeAnahtari(document.getElementById('liveMatchSearch')?.value||'');
        const iptalGoster=document.getElementById('iptalGoster')?.checked||false;
        const bulunan=gorunen.filter(r=>(iptalGoster||r.m.durum!=='iptal')&&(!search||skorEslesmeAnahtari((r.m.fiksturNo||'')+' '+(r.m.etiket||macEtiketi(r.m.hukOkul,r.m.muhOkul))).includes(search)));
        const but=(text,cb,cls='',disabled=false)=>`<button class="ops-menu-btn ${cls}" ${disabled?'disabled':''} onclick="${cb}">${text}</button>`;
        let html='<table class="tutanak-table ops-table"><thead><tr><th>Karşılaşma</th><th>Durum</th><th>3/3</th><th>Puan (H / M)</th><th>Süre (H / M)</th><th>Sonuç</th><th>İşlemler</th></tr></thead><tbody>';
        bulunan.forEach(r=>{
            const kap=r.m.durum==='kapali',iptal=r.m.durum==='iptal',otomatikSure=otomatikSureleriDerle(r.m),sure=
                r.m.sureEsitlik?.kaynak==='otomatik'
                    ?(otomatikSure.tamamlandi?r.m.sureEsitlik:null)
                    :(r.m.sureEsitlik||(otomatikSure.tamamlandi
                        ?{hukSaniye:otomatikSure.toplam.huk,muhSaniye:otomatikSure.toplam.muh,kaynak:'otomatik'}
                        :null));
            const state=r.resmiSonuc && !kap && !iptal?'Fikstür kesin · arşivde':
                r.m.sonuc?.senkronDurum==='tamam'?'Eşitlendi':(kap&&r.m.sonuc?.senkronDurum==='fikstur_eslesme_gerekli'?'Fikstür eşleşmesi gerekli':kap?'Senkron bekliyor':iptal?'İptal':'Açık');
            const tip=kap?'KAPALI':iptal?'İPTAL':r.resmiSonuc?'RESMÎ KESİN':'AÇIK';
            const badgeCls=kap?'is-closed':iptal?'is-cancel':r.resmiSonuc?'is-official':'is-open';
            const kayitliSonuc=r.m.sonuc||{};
            const kesinPuan=kap&&Number.isFinite(kayitliSonuc.puanHuk)&&Number.isFinite(kayitliSonuc.puanMuh);
            const puan=kesinPuan?`${kayitliSonuc.puanHuk} / ${kayitliSonuc.puanMuh}`:(kap&&['hukmen','yonetici_karari','cift_eleme'].includes(kayitliSonuc.yontem)?'— / —':`${r.hamPuan.huk} / ${r.hamPuan.muh}`);
            const puanAciklamasi=kesinPuan?'Resmî sonuç':r.hamPuan.sayi?`${r.hamPuan.sayi} kayıt · ${r.ready?'3/3 tamam':'kısmi'}`:'Puan yok';
            const f=`'${secimler.kategori}','${r.id}'`;
            let actions='';
            if(r.m.isPending || [r.m.hukOkul,r.m.muhOkul].some(n=>fiksturIstisnaNorm(n)==='boş')){
                actions+='<span class="sure-hint">Rakip bekleniyor</span>';
            } else if(iptal) actions+=but('↩ İptali Kaldır',`macIptaliniDegistir(${f},false)`,'is-primary');
            else {
                if(!kap&&!r.resmiSonuc)actions+=but('✓ Sonucu Kesinleştir',`macDurumuDegistir(${f},'kapali')`,'is-primary',!r.geciciSonuc?.ready);
                let istisnalar='';
                if(!kap&&r.resmiSonuc){istisnalar+=but('✏ Resmî Galibi Düzelt',`yoneticiResmiGalibiDuzelt(${f})`,'is-accent');istisnalar+='<div class="sure-hint">Yalnız bu maçın galibi değiştirilir.</div>'; }
                if(kap&&r.m.sonuc?.senkronDurum!=='tamam'){istisnalar+=but('☁ Fikstür Senkronunu Onar',`macEsitlemeyiTekrarDene(${f})`,'is-warn');}
                istisnalar+=but('⏱ Süreleri Gör / Düzelt',`sureModalAc(${f})`,'is-info',kap && !sureKapanmisMacKaydiIzni(r.m));
                if(!kap){
                    if(!r.ready&&r.m.hukOkul&&r.m.muhOkul)
                        istisnalar+=but('🛟 Taslaklardan puan kurtar',`yoneticiEksikJuriTaslaklariniKurtar('${secimler.kategori}','${r.id}')`,'is-warn');

                    istisnalar+=but('↻ Ortak Süre Sayaçlarını Sıfırla',`yoneticiMacSayaclariniSifirla(${f})`,'is-warn');

                    istisnalar+=but('✏ Resmî Puanı Manuel Onayla',`yoneticiManuelSonucEkraniAc(${f})`,'is-primary');
                    istisnalar+=but('⚖ Hükmen Sonuç',`macHukmenKapat(${f})`,'is-warn');
                    istisnalar+=but('⛔ İki Okul da Gelmedi',`macCiftElemeIleKapat(${f})`,'is-danger');
                    istisnalar+=but('🛡 Gerekçeli Yönetici Kararı',`yoneticiKarariylaKapat(${f})`,'is-accent');
                    istisnalar+=but('✕ Maçı İptal Et',`macIptaliniDegistir(${f},true)`,'');
                    if(!r.m._sanal)istisnalar+=but('🗑 Maç Kaydını Sil',`yoneticiMacKaydiniSil(${f})`,'is-danger');
                }else{
                    if(!r.ready&&r.m.hukOkul&&r.m.muhOkul)
                        istisnalar+=but('🛟 Eksik jüri puanlarını kurtar',`yoneticiEksikJuriTaslaklariniKurtar('${secimler.kategori}','${r.id}')`,'is-warn');
                    istisnalar+=but('↩ Yeniden Aç (Sonucu Geri Al)',`macDurumuDegistir(${f},'acik')`,'is-primary');
                    istisnalar+=but('🔗 Fikstürle Manuel Eşleştir',`yoneticiFiksturSonucEslestirEkraniAc(${f})`,'is-info');
                }
                actions+=`<details class="live-extras"><summary>⚙ Diğer işlemler</summary><div class="live-extras-menu">${istisnalar}</div></details>`;
            }
            const noPill=r.m.fiksturNo?`<span class="ops-no-pill">#${r.m.fiksturNo}</span>`:'';
            const zaman=[r.m.fiksturTarih,r.m.fiksturSaat].filter(Boolean).join(' · ');
            const matchCell=`<div class="ops-match-cell">${noPill}<div class="ops-match-teams"><b>${htmlEscape(r.m.hukOkul||'—')}</b> <span class="ops-vs">vs</span> <b>${htmlEscape(r.m.muhOkul||'—')}</b>${zaman?`<small>${htmlEscape(zaman)}</small>`:''}</div></div>`;
            html+=`<tr><td>${matchCell}</td><td><span class="ops-badge ${badgeCls}">${tip}</span><div class="ops-sub">${htmlEscape(state)}</div></td><td class="${r.ready?'jury-ok':'jury-missing'} ops-num">${r.total?`${r.tam}/${r.total}`:`${r.kayitliTam}/${r.kayitliOgrenci}`}${(!r.total&&r.kayitliOgrenci)||r.sorunlar?.some(x=>x.includes("doğrulanmış öğrenci kadrosu eşleşmesi")||x.includes("puanlanan öğrenci seçilen kayıtlı okul listesinde bulunamadı")||x.includes("İki takım aynı öğrenci kadrosuna"))?'<div class="ops-warn-sub">Kadro eşleşmesi gerekli</div>':''}${r.eksik?`<div class="ops-sub">${htmlEscape(r.eksikRoller.join(', '))}</div>`:''}</td><td class="sure-skor ops-num"><b>${puan}</b><div class="ops-sub">${htmlEscape(puanAciklamasi)}</div></td><td class="sure-skor ops-num">${sure?`${sure.hukSaniye!=null?sureyiMetneDonustur(sure.hukSaniye):'—'} / ${sure.muhSaniye!=null?sureyiMetneDonustur(sure.muhSaniye):'—'}${sure.kaynak==='otomatik'?'<div class="ops-sub" style="color:#7dd3fc">Sayaçtan</div>':''}`:(()=>{const t=tahminiSureToplami(r.m);return t?`${sureyiMetneDonustur(t.huk)} / ${sureyiMetneDonustur(t.muh)}<div class="ops-sub" style="color:#facc15">TAHMİNİ · resmî değil</div>`:'— / —';})()}</td><td class="ops-result-cell">${htmlEscape(r.durumText)}</td><td class="live-actions">${actions}</td></tr>`;
        });
        div.innerHTML=html+(bulunan.length?'':'<tr><td colspan="7">'+
            (yoneticiMacGorunumu==='arsiv'?'Henüz arşivlenmiş maç bulunmuyor.':'Aktif maç bulunmuyor.')+
            '</td></tr>')+'</tbody></table>';
        const archiveCount=arsivdekiler.length,activeCount=aktifler.length;
        const viewConfig=[
            ['aktif','liveViewAktif',`Aktif Maçlar (${activeCount})`],
            ['arsiv','liveViewArsiv',`Arşiv (${archiveCount})`]
        ];
        for(const [view,id,label] of viewConfig){
            const b=document.getElementById(id);
            if(b){b.textContent=label;b.classList.toggle('is-active',yoneticiMacGorunumu===view);}
        }
    }

    async function yoneticiEksikJuriTaslaklariniKurtar(kategori,macId){
      if(!adminYetkiliMi()||!navigator.onLine||!firebaseBagli)
        return alert('Eksik jüri puanlarını kurtarmak için çevrimiçi yönetici girişi gerekir.');
      const lock='juri-puan-kurtarma|'+kategori+'|'+macId;
      if(aktifSonucIslemleri.has(lock))return;
      aktifSonucIslemleri.add(lock);
      try{
        const mac=await yoneticiMaciniHazirla(kategori,macId);
        if(!mac?.hukOkul||!mac?.muhOkul)throw new Error('Maçın iki okul bilgisi doğrulanamadı.');
        const [oSnap,pSnap,dSnap,aSnap]=await Promise.all([
          db.ref('okullar/'+kategori).once('value'),
          db.ref('puanlar/'+kategori).once('value'),
          db.ref('puanTaslaklari/'+kategori+'/'+macId).once('value'),
          db.ref('arsiv/juriSureOlaylari/'+kategori).once('value')
        ]);
        const okullar=puanlamaRosteriGetir(oSnap),mevcut={};
        pSnap.forEach(ch=>{
          const v=ch.val();
          if(v?.secim&&v?.puanlar)mevcut[puanKayitKimligi(v.secim,kayitMacId(v))]=true;
        });
        const tarafBilgisi=(tarafRaw,okulRaw)=>{
          const t=String(tarafRaw||'').toLocaleUpperCase('tr-TR');
          if(t==='HÜKÜMET'||t==='HUKUMET'||t==='HUK')return {taraf:'huk',label:'HÜKÜMET',okul:mac.hukOkul};
          if(t==='MUHALEFET'||t==='MUH')return {taraf:'muh',label:'MUHALEFET',okul:mac.muhOkul};
          const okul=skorEslesmeAnahtari(okulRaw);
          if(okul&&(okul===skorEslesmeAnahtari(mac.hukOkul)||okul===skorEslesmeAnahtari(mac.ogrenciKaynaklari?.huk)))
            return {taraf:'huk',label:'HÜKÜMET',okul:mac.hukOkul};
          if(okul&&(okul===skorEslesmeAnahtari(mac.muhOkul)||okul===skorEslesmeAnahtari(mac.ogrenciKaynaklari?.muh)))
            return {taraf:'muh',label:'MUHALEFET',okul:mac.muhOkul};
          return null;
        };
        const rosterEtiketi=(bare,side)=>{
          const canonical=macOgrenciAdiniCoz(mac,bare);
          const source=guvenliKadroKaynagiBul(okullar,mac,side.taraf,[]);
          if(!source||!okullar[source]?.length)return '';
          const idx=okullar[source].findIndex(x=>skorEslesmeAnahtari(macOgrenciAdiniCoz(mac,x))===skorEslesmeAnahtari(canonical));
          return idx<0?'':canonical+' ('+(idx<3?(idx+1)+'. Konuşmacı':'Grup Sözcüsü')+')';
        };
        const validScores=raw=>{
          const p=Array.isArray(raw)?Object.fromEntries(raw.map((x,i)=>[String(i),x])):(raw||{});
          return krit.every((k,i)=>{
            const n=Number(p[i]??p[String(i)]);
            return Number.isInteger(n)&&n>=1&&n<=k.m;
          })?p:null;
        };
        const adaylar=new Map(),kismi=[];
        const add=(secim,raw,source,sourceRef=null,sourceRecord=null,stamp=0)=>{
          const puanlar=validScores(raw);
          if(!puanlar){kismi.push((secim?.juriAd||secim?.juri||'Jüri')+' · '+(secim?.ogr||'Öğrenci')+' ('+source+', 13 kriter tam değil)');return;}
          const kayitId=puanKayitKimligi(secim,macId);
          if(mevcut[kayitId])return;
          const onceki=adaylar.get(kayitId);
          if(onceki&&Number(onceki.stamp||0)>=Number(stamp||0))return;
          const record={
            secim:{...secim},puanlar,macId,mac:macEskiEtiketi(mac.hukOkul,mac.muhOkul),
            macEtiketi:mac.etiket||macEtiketi(mac.hukOkul,mac.muhOkul),
            clientId:secim.juriClientId||sourceRecord?.clientId||sourceRecord?.cihazId||'',
            createdAt:Number(stamp||sourceRecord?.createdAt||Date.now()),
            localUpdatedAt:Number(stamp||sourceRecord?.localUpdatedAt||Date.now()),
            updatedAt:firebase.database.ServerValue.TIMESTAMP,queuedOffline:false,
            recoveredFromScoreEvidence:true,recoverySource:source
          };
          adaylar.set(kayitId,{kayitId,record,source,sourceRef,sourceRecord,stamp});
        };
        aSnap.forEach(ch=>{
          const e=ch.val()||{};
          if(String(e.macId||'')!==String(macId)||e.islem!=='puan_kayit_aktarimi'||
             !String(e.durum||'').startsWith('puanlar_gonderildi')||e.puanGonderildi!==true)return;
          const side=tarafBilgisi(e.taraf,e.okul);
          const juri=String(e.juri||'').trim(),juriAd=String(e.juriAd||'').trim();
          const bare=String(e.ogrenci||e.secim?.ogr||'').split(' (')[0].trim();
          if(!side||!BEKLENEN_JURILER.includes(juri)||!juriAd||!bare)return;
          const ogr=rosterEtiketi(bare,side);
          if(!ogr){kismi.push(juriAd+' ('+juri+') · '+bare+' (öğrenci listesiyle eşleşmedi)');return;}
          const secim={kategori,macId,hukOkul:mac.hukOkul,muhOkul:mac.muhOkul,juri,juriAd,okul:side.okul,ogr,taraf:side.label};
          const stamp=Number(e.puanGonderildiAt||e.puanGondermeAniClient||e.updatedAt||e.createdAt||e.clientAt||0);
          add(secim,e.puanVerisi||e.puanlar,'Başarılı jüri işlem günlüğü',null,{...e,logId:ch.key},stamp);
        });
        dSnap.forEach(ch=>{
          const draft=ch.val()||{},s=draft.secim||{};
          if(!draft.puanlar||draft.durum==='gonderildi'||String(draft.macId||macId)!==String(macId))return;
          const side=tarafBilgisi(s.taraf,s.okul);
          const juri=String(s.juri||'').trim(),juriAd=String(s.juriAd||'').trim();
          if(!side||!BEKLENEN_JURILER.includes(juri)||!juriAd||!s.ogr)return;
          const bare=String(s.ogr).split(' (')[0].trim(),ogr=rosterEtiketi(bare,side);
          if(!ogr){kismi.push(juriAd+' ('+juri+') · '+bare+' (taslak öğrenci listesiyle eşleşmedi)');return;}
          const secim={...s,kategori,macId,hukOkul:mac.hukOkul,muhOkul:mac.muhOkul,juri,juriAd,okul:side.okul,ogr,taraf:side.label};
          add(secim,draft.puanlar,'Firebase bulut taslağı',
            db.ref('puanTaslaklari/'+kategori+'/'+macId+'/'+ch.key),draft,
            Number(draft.localUpdatedAt||draft.updatedAt||0));
        });
        const rows=[...adaylar.values()];
        if(!rows.length)return alert('Yeni ve 13/13 doğrulanabilir kurtarma kaydı bulunamadı.\n'+
          (kismi.length?'İnceleme gerektiren kayıt: '+kismi.length+'\n'+kismi.slice(0,10).join('\n'):'')+
          '\nMevcut puanlar, maç durumu ve kesinleşmiş sonuç değiştirilmedi.');
        const list=rows.map(x=>'• '+x.record.secim.juriAd+' ('+x.record.secim.juri+') · '+x.record.secim.ogr+' · '+x.source).join('\n');
        if(!confirm('EKSİK JÜRİ PUANLARINI KURTAR\n\n'+rows.length+' yeni 13/13 değerlendirme bulundu:\n'+list+
          '\n\nYalnızca eksik öğretmen değerlendirmeleri eklenecek. Var olan kayıtların üzerine yazılmayacak. '+
          'Maçın açık/kapalı durumu, resmî sonucu ve kazanan alanı değiştirilmeyecek.\n\nAktarılsın mı?'))return;
        let restored=0,already=0,failed=0;
        for(const item of rows){
          try{
            const ref=db.ref('puanlar/'+kategori+'/'+item.kayitId);
            const tx=await ref.transaction(cur=>cur?cur:item.record,undefined,false);
            const live=tx.snapshot?.val()||null;
            if(!tx.committed){if(live)already++;else failed++;continue;}
            if(!firebasePuanKaydiEslesiyor(live,item.record)){failed++;continue;}
            restored++;
            await db.ref('arsiv/juriPuanKurtarma/'+kategori+'/'+macId+'/'+item.kayitId).set({
              islem:'eksik_juri_degerlendirmesi_kurtarma',kategori,macId,kayitId:item.kayitId,
              kaynak:item.source,kaynakLogId:item.sourceRecord?.logId||'',
              juri:item.record.secim.juri,juriAd:item.record.secim.juriAd,
              okul:item.record.secim.okul,ogr:item.record.secim.ogr,kriterler:item.record.puanlar,
              geriYuklenen:item.record,mevcutMacSonucuKorundu:true,
              createdAt:firebase.database.ServerValue.TIMESTAMP
            }).catch(err=>console.warn('Kurtarma denetim kaydı yazılamadı:',err));
            if(item.sourceRef)await item.sourceRef.transaction(cur=>{
              if(!cur||cur.durum==='gonderildi')return cur;
              return {...cur,durum:'gonderildi',tamamlandiAt:Date.now(),
                yoneticiTarafindanKurtarildi:true,geriYuklenenKayitId:item.kayitId};
            },undefined,false).catch(err=>console.warn('Taslak işareti güncellenemedi:',err));
          }catch(err){console.error('Puan kurtarılamadı:',item.kayitId,err);failed++;}
        }
        alert('Kurtarma tamamlandı.\n\nEklenen ayrı jüri değerlendirmesi: '+restored+
          '\nZaten mevcut kayıt: '+already+'\nAktarılamayan: '+failed+
          (kismi.length?'\nİnceleme gerektiren: '+kismi.length+' kayıt':'')+
          '\n\nMaçın durumu, resmî sonucu ve kazanan alanı değiştirilmedi.');
        if(document.getElementById('liveMatches'))renderYoneticiCanliPanel();
      }catch(err){alert('İşlem günlüğü / bulut taslağı taraması yapılamadı: '+(err?.message||err));}
      finally{aktifSonucIslemleri.delete(lock);}
    }

    async function macHukmenKapat(kategori,macId){
        if(!adminYetkiliMi())return alert('Yönetici yetkisi gerekiyor.');
        if(!navigator.onLine||!firebaseBagli)return alert('Hükmen sonuç çevrimiçi kaydedilmelidir.');
        const lock=kategori+'|'+macId;
        if(aktifSonucIslemleri.has(lock))return;
        aktifSonucIslemleri.add(lock);
        try{
            const m=await yoneticiMaciniHazirla(kategori,macId);
            if(m.durum!=='acik')throw new Error('Yalnız açık maçlar hükmen kapatılabilir.');
            if([m.hukOkul,m.muhOkul].some(x=>!x||['boş','bay'].includes(fiksturIstisnaNorm(x))))
                throw new Error('Hükmen kapatma için iki okulun da belirlenmiş olması gerekir.');
            const absent=prompt(`GELMEYEN okul hangisi?\n1 — ${m.hukOkul} (Hükümet)\n2 — ${m.muhOkul} (Muhalefet)\n\n1 veya 2 yazın:`);
            if(absent===null)return;
            if(!['1','2'].includes(absent.trim()))throw new Error('Gelmediği doğrulanan taraf 1 veya 2 olarak seçilmelidir.');
            const maglup=absent.trim()==='1'?m.hukOkul:m.muhOkul;
            const kazanan=absent.trim()==='1'?m.muhOkul:m.hukOkul;
            const gerekce=puanMetniNormalize(prompt(`Hükmen kapatma gerekçesi (${maglup}):`,'Karşı okul maça katılmadı')||'');
            if(!gerekce)return;
            const fixture=await fiksturEslesmesiniBul(kategori,m.hukOkul,m.muhOkul);
            const fSnap=await db.ref('fikstur/tekSalon_2026_2027').once('value');
            const f=fSnap.val()||{};
            const onceki=f.winners?.[fixture.no];
            if(onceki&&skorEslesmeAnahtari(onceki)!==skorEslesmeAnahtari(kazanan))throw new Error('Fikstürde ters yönde seçilmiş bir galip var. Önce o seçimi kaldırın.');
            if(!confirm(`HÜKMEN SONUÇ ONAYI\n\nGelmeyen: ${maglup}\nGalip: ${kazanan}\nGerekçe: ${gerekce}\n\nJüri puanları şartı ARANMAYACAK. Fikstürde galip üst tura aktarılacak. Onaylıyor musunuz?`))return;
            const sonuc={kazanan,maglup,yontem:'hukmen',gerekce,puanHuk:null,puanMuh:null,sureHuk:m.sureEsitlik?.hukSaniye??null,sureMuh:m.sureEsitlik?.muhSaniye??null,macNo:fixture.no,kategori,macId,createdAt:Date.now(),senkronDurum:'bekliyor'};
            const r=await db.ref(`maclar/${kategori}/${macId}`).transaction(cur=>{
                if(!cur||cur.durum!=='acik'||cur.updatedAt!==m.updatedAt)return;
                cur.durum='kapali';cur.closedAt=Date.now();cur.updatedAt=Date.now();cur.version=(cur.version||0)+1;cur.sonuc=sonuc;
                return cur;
            },undefined,false);
            if(!r.committed)throw new Error('Maç başka bir cihazda değişmiş. Güncel durumu kontrol edin.');
            try{await macSonucunuIkiAgacaYansit(kategori,macId,r.snapshot.val(),sonuc,fixture);alert('Maç hükmen kapatıldı ve galip fikstüre işlendi.');}
            catch(err){alert('Hükmen maç KAPATILDI, ancak fikstür senkronu eksik: '+(err?.message||err)+'\nSenkronu Onar düğmesini kullanın.');}
        }catch(err){alert('Hükmen kapatma yapılamadı: '+(err?.message||err));}
        finally{aktifSonucIslemleri.delete(lock);}
    }

    // İki taraf da katılmazsa hiçbir okul üst tura çıkarılmaz. Bu işlem BAY değildir.
    async function macCiftElemeIleKapat(kategori,macId){
      if(!adminYetkiliMi())return alert('Yönetici yetkisi gerekiyor.');
      if(!navigator.onLine||!firebaseBagli)return alert('Çift eleme kararı için Firebase bağlantısı gerekli.');
      const lock=kategori+'|'+macId;
      if(aktifSonucIslemleri.has(lock))return;
      aktifSonucIslemleri.add(lock);
      try{
        const m=await yoneticiMaciniHazirla(kategori,macId);
        if(m.durum!=='acik')throw new Error('Yalnız açık maçlar çift eleme kararıyla kapatılabilir.');
        if([m.hukOkul,m.muhOkul].some(x=>!x||['boş','bay'].includes(fiksturIstisnaNorm(x))))
          throw new Error('İki okul da belli olmalı. Rakip bekleyen maç çift eleme ile kapatılamaz.');
        const fixture=await fiksturEslesmesiniBul(kategori,m.hukOkul,m.muhOkul);
        const f=(await db.ref(FIKSTUR_ISTISNA_YOLU).once('value')).val()||{};
        if(f.winners?.[fixture.no]||f.finalizedMatches?.[fixture.no])throw new Error('Fikstürde bu maçın galibi veya kesinleşmiş sonucu var. Önce bu kaydı kontrol edin.');
        const pts=await db.ref('puanlar/'+kategori).once('value');
        const count=Object.keys(yoneticiMacaAitHamPuanlar(pts,macId)).length;
        if(count)throw new Error('Bu maç için jüri puanları mevcut. Önce arşivli puan temizliğiyle kayıtları inceleyin.');
        const gerekce=puanMetniNormalize(prompt(`İKİ OKUL DA KATILMADI\n\n${m.hukOkul}\n${m.muhOkul}\n\nKarar gerekçesini girin:`,'Her iki okulun da maça katılmaması nedeniyle çift eleme kararı')||'');
        if(!gerekce)return;
        if(gerekce.length<12)throw new Error('Gerekçe en az 12 karakter olmalıdır.');
        if(prompt(`ÇİFT ELEME ONAYI\n\n#${fixture.no}\n${m.hukOkul}\n${m.muhOkul}\n\nHer iki okul ELENECEK, GALİP OLMAYACAK.\nÜst tur gerekirse yeniden planlanacaktır.\n\nOnaylamak için CIFT ELEME yazın:`)!=='CIFT ELEME')return;
        const sonuc={kazanan:null,maglup:null,yontem:'cift_eleme',gerekce,elenenOkullar:[m.hukOkul,m.muhOkul],
          puanHuk:null,puanMuh:null,macNo:fixture.no,kategori,macId,createdAt:Date.now(),senkronDurum:'bekliyor'};
        await db.ref(`arsiv/yoneticiKararlari/${kategori}/${Date.now()}_${macId}`).set({
          kategori,macId,oncekiMac:m,sonuc,createdAt:firebase.database.ServerValue.TIMESTAMP});
        const r=await db.ref(`maclar/${kategori}/${macId}`).transaction(cur=>{
          if(!cur||cur.durum!=='acik'||cur.updatedAt!==m.updatedAt)return;
          cur.durum='kapali';cur.closedAt=Date.now();cur.updatedAt=Date.now();cur.version=(cur.version||0)+1;cur.sonuc=sonuc;
          return cur;
        },undefined,false);
        if(!r.committed)throw new Error('Maç başka cihazda değişti. Güncel durumu kontrol edin.');
        try{
          await macSonucunuIkiAgacaYansit(kategori,macId,r.snapshot.val(),sonuc,fixture);
          alert('ÇİFT ELEME kaydedildi. İki okul elendi, galip oluşturulmadı. Üst turu ayrıca düzenleyin.');
        }catch(err){alert('İki okul ELENDİ; ancak fikstür senkronu eksik: '+(err?.message||err)+'\nSenkronu Onar kullanın.');}
      }catch(err){alert('Çift eleme uygulanamadı: '+(err?.message||err));}
      finally{aktifSonucIslemleri.delete(lock);}
    }

    async function macIptaliniDegistir(kategori,macId,iptalEt){
        if(!adminYetkiliMi())return alert('Yönetici yetkisi gerekiyor.');
        if(!navigator.onLine||!firebaseBagli)return alert('İptal işlemi için bağlantı gerekiyor.');
        const lock=kategori+'|'+macId;
        if(aktifSonucIslemleri.has(lock))return;
        aktifSonucIslemleri.add(lock);
        try{
            const m=await yoneticiMaciniHazirla(kategori,macId);
            if(iptalEt){
                if(m.durum!=='acik')throw new Error('Yalnız açık maç iptal edilebilir.');
                const p=await db.ref('puanlar/'+kategori).once('value');
                if(snapshotKayitlariniTekillestir(p).some(x=>kayitMacId(x)===macId))throw new Error('Bu maça puan girilmiş. Puanlı maç iptal edilemez; sonuçların önce incelenmesi gerekir.');
            } else if(m.durum!=='iptal')throw new Error('Bu maç iptal edilmemiş.');
            if(!confirm(iptalEt?'Maçı iptal edip jüri seçiminden kaldırmak istiyor musunuz? Resmî fikstür ve veriler silinmez.':'Maç iptalini kaldırıp yeniden puanlamaya açmak istiyor musunuz?'))return;
            const r=await db.ref(`maclar/${kategori}/${macId}`).transaction(cur=>{
                if(!cur||cur.updatedAt!==m.updatedAt||cur.durum!==(iptalEt?'acik':'iptal'))return;
                cur.durum=iptalEt?'iptal':'acik';cur.iptal=iptalEt?{tarih:Date.now(),aciklama:'Yönetici tarafından iptal edildi'}:null;cur.updatedAt=Date.now();
                return cur;
            },undefined,false);
            if(!r.committed)throw new Error('Maç başka cihazda değiştirildi.');
            alert(iptalEt?'Maç iptal edildi. Fikstür ve geçmiş kayıtlar korundu.':'Maç yeniden açıldı.');
        }catch(err){alert('Maç iptali işlenemedi: '+(err?.message||err));}
        finally{aktifSonucIslemleri.delete(lock);}
    }

    // Sadece bu maçın puanlarını hedefler. Veriyi önce arşive yazar; CAS transaction
    // esnasında yeni puan / başka cihaz değişikliği görülürse temizleme iptal edilir.
    function yoneticiMacaAitHamPuanlar(snapshot,macId){
        const rows={};
        snapshot.forEach(c=>{
            const v=c.val();
            if(v?.secim && v?.puanlar && kayitMacId(v)===macId)rows[c.key]=v;
        });
        return rows;
    }

    async function yoneticiMacPuanlariniArsivleVeTemizle(kategori,macId,aciklama,ekMac=null){
        const pRef=db.ref('puanlar/'+kategori);
        const ilk=await pRef.once('value');
        const hedefler=yoneticiMacaAitHamPuanlar(ilk,macId);
        const keys=Object.keys(hedefler);
        if(!keys.length)return {sayi:0,arsivYolu:''};
        const arKey=Date.now()+'_'+macId+'_'+hash32(keys.join('|')+'|'+Math.random());
        const arsivYolu=`arsiv/yoneticiPuanTemizligi/${kategori}/${arKey}`;
        await db.ref(arsivYolu).set({kategori,macId,aciklama,createdAt:firebase.database.ServerValue.TIMESTAMP,
            mac:ekMac||null,puanKayitSayisi:keys.length,puanlar:hedefler});
        const before=JSON.stringify(hedefler);
        const trans=await pRef.transaction(cur=>{
            const curRows={};
            for(const [key,value] of Object.entries(cur||{})){
                if(value?.secim && value?.puanlar && kayitMacId(value)===macId)curRows[key]=value;
            }
            if(JSON.stringify(curRows)!==before)return;
            const out={...(cur||{})};
            for(const key of keys)delete out[key];
            return Object.keys(out).length?out:null;
        },undefined,false);
        if(!trans.committed)throw new Error('Puanlar başka cihazdan değişti. Silme yapılmadı; arşiv korundu. Verileri yenileyip tekrar deneyin.');
        // Bu cihazdaki henüz gönderilmemiş aynı maça ait puanlar merkezi veriyi geri doldurmasın.
        const q=offlineKuyrukGetir();let changed=false;
        for(const [key,item] of Object.entries(q)){
            if(item.kategori===kategori && item.macId===macId){delete q[key];changed=true;}
        }
        if(changed)offlineKuyrukKaydet(q);
        return {sayi:keys.length,arsivYolu};
    }

    // Hatalı öğrenci listesine rağmen özel sonuç; olağan 3/3 jüri hesabına alternatif değildir.
    // Kazanan/yasal gerekçe açıkça yönetici tarafından seçilir ve iki ağaçla senkronlanır.
    async function yoneticiKarariylaKapat(kategori,macId){
        if(!adminYetkiliMi())return alert('Yönetici yetkisi gerekiyor.');
        if(!navigator.onLine||!firebaseBagli)return alert('Yönetici kararı yalnız çevrimiçi kaydedilebilir.');
        const lock=kategori+'|'+macId;
        if(aktifSonucIslemleri.has(lock))return;
        aktifSonucIslemleri.add(lock);
        try{
            const m=await yoneticiMaciniHazirla(kategori,macId);
            if(m.durum!=='acik')throw new Error('Yalnız açık maçlar özel kararla kapatılabilir.');
            const secim=prompt(`İSTİSNAİ YÖNETİCİ KARARI\n\nKazanan okulu seçin:\n1 — ${m.hukOkul}\n2 — ${m.muhOkul}\n\n1 veya 2 girin:`);
            if(secim===null)return;
            if(!['1','2'].includes(secim.trim()))throw new Error('Kazanan 1 veya 2 ile seçilmeli.');
            const kazanan=secim.trim()==='1'?m.hukOkul:m.muhOkul;
            const maglup=secim.trim()==='1'?m.muhOkul:m.hukOkul;
            const gerekce=puanMetniNormalize(prompt('3/3 jüri veya öğrenci kaydı kontrolü neden atlanıyor? Gerekçeyi ayrıntılı yazın:','Öğrenci listesi ve deneme puanlarının uyuşmaması nedeniyle yönetici kararı')||'');
            if(!gerekce)return;
            if(gerekce.length<12)throw new Error('Denetlenebilir gerekçe en az 12 karakter olmalıdır.');
            const fixture=await fiksturEslesmesiniBul(kategori,m.hukOkul,m.muhOkul);
            const mevcutFikstur=(await db.ref('fikstur/tekSalon_2026_2027').once('value')).val()||{};
            const eski=mevcutFikstur.winners?.[fixture.no];
            if(eski && skorEslesmeAnahtari(eski)!==skorEslesmeAnahtari(kazanan))throw new Error('Fikstürde farklı galip kaydedilmiş. Önce resmi fikstür sonucunu kontrol edin.');
            const p=await db.ref('puanlar/'+kategori).once('value');
            const puanSayisi=Object.keys(yoneticiMacaAitHamPuanlar(p,macId)).length;
            const yes=prompt(`YÖNETİCİ KARARI İLE KAPAT\n\n${m.hukOkul} — ${m.muhOkul}\nGalip: ${kazanan}\nGerekçe: ${gerekce}\nBu maçta ${puanSayisi} puan kaydı var; kayıtlar SİLİNMEYECEK.\n\n3/3 jüri ve öğrenci eşleşmesi kontrolü YALNIZ BU MAÇTA atlanacak.\nGalip sonraki tura aktarılacak.\n\nOnay için KARAR yazın:`);
            if(yes!=='KARAR')return;
            const sonuc={kazanan,maglup,yontem:'yonetici_karari',gerekce,puanHuk:null,puanMuh:null,
                sureHuk:m.sureEsitlik?.hukSaniye??null,sureMuh:m.sureEsitlik?.muhSaniye??null,
                macNo:fixture.no,kategori,macId,createdAt:Date.now(),senkronDurum:'bekliyor',
                yoneticiIstisnasi:true,puanKayitSayisi:puanSayisi};
            const auditRef=db.ref(`arsiv/yoneticiKararlari/${kategori}/${Date.now()}_${macId}`);
            await auditRef.set({kategori,macId,mac:{...m},sonuc,createdAt:firebase.database.ServerValue.TIMESTAMP});
            const r=await db.ref(`maclar/${kategori}/${macId}`).transaction(cur=>{
                if(!cur||cur.durum!=='acik'||cur.updatedAt!==m.updatedAt)return;
                cur.durum='kapali';cur.closedAt=Date.now();cur.updatedAt=Date.now();cur.version=(cur.version||0)+1;cur.sonuc=sonuc;
                return cur;
            },undefined,false);
            if(!r.committed)throw new Error('Maç başka cihazda değişti. Karar kaydedilmedi; yeniden kontrol edin.');
            try{await macSonucunuIkiAgacaYansit(kategori,macId,r.snapshot.val(),sonuc,fixture);
                alert('Yönetici kararıyla maç kesinleştirildi. Gerekçe arşive, galip sonraki tura işlendi.');}
            catch(err){alert('Yönetici kararıyla maç KAPATILDI ancak fikstür eşitleme tamamlanamadı: '+(err?.message||err)+'\nSenkronu Onar seçeneğini kullanın.');}
        }catch(err){alert('Yönetici kararı uygulanamadı: '+(err?.message||err));}
        finally{aktifSonucIslemleri.delete(lock);}
    }

    async function yoneticiMacKaydiniSil(kategori,macId){
        if(!adminYetkiliMi())return alert('Yönetici yetkisi gerekiyor.');
        if(!navigator.onLine||!firebaseBagli)return alert('Silme için çevrimiçi bağlantı gereklidir.');
        const lock=kategori+'|'+macId;
        if(aktifSonucIslemleri.has(lock))return;
        aktifSonucIslemleri.add(lock);
        try{
            const ref=db.ref(`maclar/${kategori}/${macId}`),ss=await ref.once('value'),m=ss.val();
            if(!m)throw new Error('Silinecek maç kaydı bulunamadı.');
            if(m.durum!=='acik'||m.sonuc?.kazanan)throw new Error('Sonuçlandırılmış veya iptal edilmiş maç silinemez. Önce durumu düzeltin.');
            const p=await db.ref('puanlar/'+kategori).once('value');
            const sayi=Object.keys(yoneticiMacaAitHamPuanlar(p,macId)).length;
            const text=`${m.hukOkul} — ${m.muhOkul}\n\nMaç operasyon kaydı silinecek. ${sayi} puan kaydı${sayi?' ÖNCE ARŞİVLENEREK AKTİF PUANLARDAN KALDIRILACAK':''}.\nResmî fikstür, öğrenci listeleri ve diğer maçlar korunacak; fikstürdeki maç yeniden listelenebilir.\n\nOnaylamak için MAC SIL yazın:`;
            if(prompt(text)!=='MAC SIL')return;
            const arKey=Date.now()+'_'+macId;
            await db.ref(`arsiv/silinenMacKayitlari/${kategori}/${arKey}`).set({mac:m,deletedAt:firebase.database.ServerValue.TIMESTAMP,reason:'yonetici_mac_kaydi_sil',puanKaydi:sayi});
            let scoreResult={sayi:0};
            if(sayi)scoreResult=await yoneticiMacPuanlariniArsivleVeTemizle(kategori,macId,'mac_kaydi_silme_oncesi',m);
            const r=await ref.transaction(cur=>{
                if(!cur||cur.updatedAt!==m.updatedAt||cur.durum!=='acik'||cur.sonuc?.kazanan)return;
                return null;
            },undefined,false);
            if(!r.committed)throw new Error('Maç kaydı başka cihazda değişti; silinemedi. Puan arşivini ve durumu kontrol edin.');
            alert(`Maç operasyon kaydı silindi. ${scoreResult.sayi} puan kaydı arşivlendi. Resmî fikstür ve okul/öğrenci kayıtları KORUNDU.`);
        }catch(err){alert('Maç kaydı silinemedi: '+(err?.message||err));}
        finally{aktifSonucIslemleri.delete(lock);}
    }

    // Yönetici paneli başka bilgisayarda açıkken de takımların dinamik olarak
    // çözümlenebilmesi için fikstürün aynı-origin iframe hesaplayıcısını kullanır.
    let gizliFiksturFrame=null;
    let sonFiksturMacListesi=[];
    async function fiksturEslesmesiniBul(kategori,hukOkul,muhOkul) {
        const tumFrame=document.getElementById('turnuvaFiksturFrame');
        let frame=tumFrame || gizliFiksturFrame;
        if(!frame) {
            frame=document.createElement('iframe');
            frame.id='fiksturGizliEslesme';
            frame.title='Fikstür eşleşme doğrulaması';
            frame.style.cssText='display:none;';
            document.body.appendChild(frame);
            gizliFiksturFrame=frame;
            frame.srcdoc=base64Utf8Coz(TURNUVA_FIKSTUR_B64);
        }
        let liste=null;
        for(let i=0;i<80;i++) {
            try { liste=frame.contentWindow?.fiksturTumMaclariGetir?.(); } catch(_) {}
            if(liste) break;
            await new Promise(resolve=>setTimeout(resolve,150));
        }
        if(!liste) throw new Error('Firebase fikstürü henüz açılamadı. Turnuva Ağacı ekranını bir kez açıp internet bağlantısını kontrol edin.');
        sonFiksturMacListesi=liste;
        const cat=kategori==='LİSE'?'lise':'ortaokul';
        const found=liste.filter(m=>!m.isBay && m.cat===cat && okulCiftiEslesiyor(m.team1,m.team2,hukOkul,muhOkul));
        if(found.length!==1) throw new Error(found.length?'Fikstürde bu iki okulun birden çok eşleşmesi var. Otomatik sonuç güvenli şekilde eşlenemedi.':'Fikstürde bu iki okulun geçerli eşleşmesi bulunamadı. Okul adlarının fikstürdekiyle aynı olduğundan ve önceki tur galiplerinin seçildiğinden emin olun.');
        return found[0];
    }

    // Yalnız görüntüleme: durdurulmamış sayaçlar için yazılmış tahmini süreler dahil
    // tüm kapanmış sayaçların taraf toplamı. Galip/eşitlik hesabında kullanılmaz.
    function tahminiSureToplami(m){
        const t={huk:0,muh:0};let tahmini=false,adet=0;
        for(const v of Object.values(m?.konusmaSayaclari||{})){
            if(!v||!['bitti','tamamlandi'].includes(v.durum)||!Number.isInteger(Number(v.sureSaniye)))continue;
            const taraf=v.taraf==='HÜKÜMET'?'huk':v.taraf==='MUHALEFET'?'muh':'';
            if(!taraf)continue;
            t[taraf]+=Number(v.sureSaniye);adet++;if(v.tahmini)tahmini=true;
        }
        return tahmini&&adet?t:null;
    }
    function otomatikKonusmaSureleriDogrulandiMi(mac,sure){
        const timers=Object.values(mac?.konusmaSayaclari||{});let adet=0;
        for(const taraf of ['huk','muh']){
            const records=sure?.ogrenciler?.[taraf]||[];
            if(records.length!==3)return false;
            const okulKaynak=mac?.ogrenciKaynaklari?.[taraf]||(taraf==='huk'?mac?.hukOkul:mac?.muhOkul);
            for(const record of records){
                const ad=skorEslesmeAnahtari(record?.ad);
                const matches=timers.filter(timer=>{
                    if(!timer||!['konusma_bitti','sure_doldu'].includes(timer.bitisNedeni)||skorEslesmeAnahtari(timer.ogrenci)!==ad)return false;
                    const timerSide=timer.taraf==='HÜKÜMET'?'huk':timer.taraf==='MUHALEFET'?'muh':'';
                    if(timerSide)return timerSide===taraf;
                    return skorEslesmeAnahtari(timer.okul)===skorEslesmeAnahtari(okulKaynak);
                });
                if(matches.length!==1||!Number.isInteger(Number(matches[0].sureSaniye))||Number(matches[0].sureSaniye)!==Number(record.saniye))return false;
                adet++;
            }
        }
        return adet===6;
    }

    function macGeciciSonucDurumunuHesapla(kategori,macId,m,data,fiksturDurumu={},fixtureNo=0) {
        const bekle=mesaj=>({ready:false,mesaj});
        if(!data?.ready)return bekle('3/3 jüri ve öğrenci kayıtları henüz tamamlanmadı.');
        const huk=Number(data.toplamlar?.[m.hukOkul]||0),muh=Number(data.toplamlar?.[m.muhOkul]||0);
        let kazanan='',yontem='puan';
        if(huk>muh)kazanan=m.hukOkul;
        else if(muh>huk)kazanan=m.muhOkul;
        else {
            const s=m.sureEsitlik||{};
            if(s.kaynak==='otomatik'&&!otomatikKonusmaSureleriDogrulandiMi(m,s))return bekle('Puanlar eşit. Otomatik konuşma süreleri doğrulanmalı.');
            if(skorEslesmeAnahtari(s.hukOkul)!==skorEslesmeAnahtari(m.hukOkul)||skorEslesmeAnahtari(s.muhOkul)!==skorEslesmeAnahtari(m.muhOkul)||!Number.isInteger(s.hukSaniye)||!Number.isInteger(s.muhSaniye)||s.hukSaniye<=0||s.muhSaniye<=0)return bekle('Puanlar eşit. Konuşma süreleri kaydedilince sonuç belirlenecek.');
            if(s.hukSaniye<s.muhSaniye){kazanan=m.hukOkul;yontem='sure';}
            else if(s.muhSaniye<s.hukSaniye){kazanan=m.muhOkul;yontem='sure';}
            else {
                const no=Number(fixtureNo||m.fiksturNo||m.sonuc?.macNo||0);
                const manuel=fiksturDurumu?.winnerSources?.[no],manuelGalip=fiksturDurumu?.winners?.[no];
                if(!no||manuel?.source!=='manuel'||![m.hukOkul,m.muhOkul].some(n=>skorEslesmeAnahtari(n)===skorEslesmeAnahtari(manuelGalip)))return bekle('Puan ve süreler eşit. Son savunma galibi yönetici tarafından fikstürde seçilince sonuç açıklanabilir.');
                kazanan=[m.hukOkul,m.muhOkul].find(n=>skorEslesmeAnahtari(n)===skorEslesmeAnahtari(manuelGalip));yontem='son_savunma';
            }
        }
        const no=Number(fixtureNo||m.fiksturNo||m.sonuc?.macNo||0),onceki=no?fiksturDurumu?.winners?.[no]:null;
        if(onceki&&skorEslesmeAnahtari(onceki)!==skorEslesmeAnahtari(kazanan))return bekle('Fikstürde farklı bir galip seçilmiş. Yönetici kontrolü gerekiyor.');
        return {ready:true,kazanan,yontem,puanHuk:huk,puanMuh:muh,maglup:skorEslesmeAnahtari(kazanan)===skorEslesmeAnahtari(m.hukOkul)?m.muhOkul:m.hukOkul,sureHuk:m.sureEsitlik?.hukSaniye??null,sureMuh:m.sureEsitlik?.muhSaniye??null,macNo:no||null,kategori,macId};
    }

    async function macSonucunuHesapla(kategori,macId,m,fixture) {
        const [pSnap,oSnap,fSnap]=await Promise.all([
            db.ref('puanlar/'+kategori).once('value'),db.ref('okullar/'+kategori).once('value'),db.ref('fikstur/tekSalon_2026_2027').once('value')
        ]);
        const okullar={};oSnap.forEach(c=>{okullar[c.key]=[];c.forEach(x=>okullar[c.key].push(String(x.val())));});
        const data=macTamamlamaOzeti(snapshotKayitlariniTekillestir(pSnap),macId,m,okullar);
        if(!data.ready)throw new Error('3/3 jüri ve öğrenci listesi tamamlanmadan maç kapatılamaz. '+data.sorunlar.slice(0,6).join(' · '));
        const sonuc=macGeciciSonucDurumunuHesapla(kategori,macId,m,data,fSnap.val()||{},fixture?.no);
        if(!sonuc.ready)throw new Error(sonuc.mesaj);
        return {...sonuc,createdAt:Date.now(),senkronDurum:'bekliyor'};
    }

    async function fiksturSonucunuEsitle(kategori,macId,m,sonuc,fixture) {
        const ref=db.ref('fikstur/tekSalon_2026_2027');
        const applied=await ref.transaction(cur=>{
            if(!cur || !cur.juries || !cur.topics) return;
            const onceki=cur.finalizedMatches?.[fixture.no];
            if(onceki && onceki.macId!==macId) return;
            if(cur.noWinnerMatches?.[fixture.no])return;
            const resmiKazanan=yoneticiFiksturKazanan(m,sonuc,fixture);
            const secili=cur.winners?.[fixture.no] || null;
            if (secili && skorEslesmeAnahtari(secili)!==skorEslesmeAnahtari(resmiKazanan)) return;
            if(sonuc.yontem==='son_savunma' && cur.winnerSources?.[fixture.no]?.source!=='manuel' && !onceki) return;
            cur.winners=cur.winners||{};
            cur.winnerSources=cur.winnerSources||{};
            cur.finalizedMatches=cur.finalizedMatches||{};
            cur.winners[fixture.no]=resmiKazanan;
            cur.winnerSources[fixture.no]={source:sonuc.yontem,updatedAt:Date.now(),macId};
            cur.finalizedMatches[fixture.no]={macId,kategori,kazanan:resmiKazanan,yontem:sonuc.yontem,puanHuk:sonuc.puanHuk,puanMuh:sonuc.puanMuh,sureHuk:sonuc.sureHuk,sureMuh:sonuc.sureMuh,gerekce:sonuc.gerekce||null,closedAt:Date.now(),fiksturBaglantisi:sonuc.fiksturBaglantisi||null};
            cur.updatedAt=Date.now();cur.sonIslem='juriSonucuKesinlestir';
            return cur;
        },undefined,false);
        if(!applied.committed) throw new Error('Fikstürde farklı bir galip veya kesinleşmiş sonuç var. Otomatik üzerine yazılmadı; yönetici kontrolü gerekli.');
    }

    async function merkeziAgacaKesinSonucuYaz(kategori,macId,m,sonuc,fixture) {
        const resmiKazanan=yoneticiFiksturKazanan(m,sonuc,fixture);
        const yon=sonuc.fiksturBaglantisi?.yon||yoneticiFiksturTarafiniBul(m,fixture);
        const birinciPuan=yon==='ayni'?sonuc.puanHuk:sonuc.puanMuh;
        const ikinciPuan=yon==='ayni'?sonuc.puanMuh:sonuc.puanHuk;
        let eslesti=false,engel='';
        const r=await turnuvaRef(kategori).transaction(state=>{
            state=state||{};
            state.fiksturSonuclari=state.fiksturSonuclari||{};
            const eski=state.fiksturSonuclari[sonuc.macNo];
            if(eski && eski.macId!==macId){engel='Farklı maç kaydı bu resmî numarayı kullanıyor.';return;}
            state.fiksturSonuclari[sonuc.macNo]={macNo:sonuc.macNo,macId,galip:resmiKazanan,okul1:fixture.team1,okul2:fixture.team2,puan1:birinciPuan,puan2:ikinciPuan,yontem:sonuc.yontem,updatedAt:Date.now()};
            for(const round of Object.values(state.rounds||{})){
                for(const entry of Object.values(round.matches||{})){
                    if(entry.team2==='BYE' || !okulCiftiEslesiyor(entry.team1,entry.team2,fixture.team1,fixture.team2))continue;
                    if(entry.winner && skorEslesmeAnahtari(entry.winner)!==skorEslesmeAnahtari(resmiKazanan)){
                       engel='Merkezî ağaçta başka bir galip var.';return;
                    }
                    eslesti=true;
                    const team1Birinci=skorEslesmeAnahtari(entry.team1)===skorEslesmeAnahtari(fixture.team1);
                    entry.score1=team1Birinci?birinciPuan:ikinciPuan;
                    entry.score2=team1Birinci?ikinciPuan:birinciPuan;
                    entry.provisionalWinner=resmiKazanan;
                    entry.winner=resmiKazanan;
                    entry.sonucYontemi=sonuc.yontem;
                    entry.updatedAt=Date.now();
                }
            }
            state.revision=(state.revision||0)+1;state.updatedAt=Date.now();
            return state;
        },undefined,false);
        if(!r.committed)throw new Error('Merkezî sonuç eşitlenemedi: '+(engel||'Kayıt güncellenemedi.'));
        return eslesti?'eslestirilen_agaca_islendi':'resmi_fikstur_sonuc_listesine_islendi';
    }

    async function macSonucunuIkiAgacaYansit(kategori,macId,m,sonuc,fixture) {
        if(sonuc.yontem==='cift_eleme'){
            const ref=db.ref(FIKSTUR_ISTISNA_YOLU);
            const applied=await ref.transaction(cur=>{
                if(!cur?.juries||!cur?.topics||cur.winners?.[fixture.no])return;
                const onceki=cur.finalizedMatches?.[fixture.no];
                if(onceki && (onceki.macId!==macId||onceki.yontem!=='cift_eleme'))return;
                cur.winners=cur.winners||{};
                cur.winnerSources=cur.winnerSources||{};
                cur.finalizedMatches=cur.finalizedMatches||{};
                cur.noWinnerMatches=cur.noWinnerMatches||{};
                delete cur.winners[fixture.no];
                cur.winnerSources[fixture.no]={source:'cift_eleme',updatedAt:Date.now(),macId};
                cur.finalizedMatches[fixture.no]={macId,kategori,kazanan:null,yontem:'cift_eleme',
                    elenenOkullar:sonuc.elenenOkullar,gerekce:sonuc.gerekce,closedAt:Date.now()};
                cur.noWinnerMatches[fixture.no]={macId,elenenOkullar:sonuc.elenenOkullar,
                    gerekce:sonuc.gerekce,updatedAt:Date.now()};
                cur.updatedAt=Date.now();cur.sonIslem='yoneticiCiftEleme';
                return cur;
            },undefined,false);
            if(!applied.committed)throw new Error('Fikstürde farklı maç sonucu var. Çift eleme eşitlenemedi.');
            await turnuvaRef(kategori).transaction(state=>{
                state=state||{};state.fiksturSonuclari=state.fiksturSonuclari||{};
                state.fiksturSonuclari[fixture.no]={macNo:fixture.no,macId,galip:null,
                    okul1:m.hukOkul,okul2:m.muhOkul,puan1:null,puan2:null,yontem:'cift_eleme',updatedAt:Date.now()};
                for(const round of Object.values(state.rounds||{}))for(const entry of Object.values(round.matches||{})){
                    if(entry.team2!=='BYE'&&okulCiftiEslesiyor(entry.team1,entry.team2,m.hukOkul,m.muhOkul)){
                        entry.score1=null;entry.score2=null;entry.winner='';entry.provisionalWinner='';
                        entry.status='cift_eleme';entry.updatedAt=Date.now();
                    }
                }
                state.revision=(state.revision||0)+1;state.updatedAt=Date.now();return state;
            },undefined,false);
            await db.ref(`maclar/${kategori}/${macId}/sonuc`).update({senkronDurum:'tamam',
                merkeziAgac:'cift_eleme_galipsiz',syncedAt:Date.now()});
            return;
        }
        await fiksturSonucunuEsitle(kategori,macId,m,sonuc,fixture);
        const merkezDurum=await merkeziAgacaKesinSonucuYaz(kategori,macId,m,sonuc,fixture);
        await db.ref(`maclar/${kategori}/${macId}/sonuc`).update({senkronDurum:'tamam',merkeziAgac:merkezDurum,syncedAt:Date.now()});
    }

    const aktifSonucIslemleri=new Set();
    async function macEsitlemeyiTekrarDene(kategori,macId) {
        if(!adminYetkiliMi())return alert('Bu işlem yalnızca yönetici tarafından yapılabilir.');
        const lock=kategori+'|'+macId;
        if(aktifSonucIslemleri.has(lock))return;
        if(!navigator.onLine||!firebaseBagli)return alert('Firebase bağlantısı yok.');
        aktifSonucIslemleri.add(lock);
        try {
            const s=await db.ref(`maclar/${kategori}/${macId}`).once('value');
            const m=s.val();
            if(m?.durum!=='kapali' || (!m.sonuc?.kazanan && m.sonuc?.yontem!=='cift_eleme'))throw new Error('Kesinleştirilmiş maç sonucu bulunamadı.');
            const fixture=await yoneticiFiksturuCoz(kategori,m);
            if(m.sonuc.macNo!=null && fixture.no!==m.sonuc.macNo)throw new Error('Fikstür maç numarası değişmiş. Manuel kontrol gerekli.');
            if(m.sonuc.macNo==null){
                const fixed=await db.ref(`maclar/${kategori}/${macId}/sonuc`).transaction(cur=>{
                    if(!cur || cur.macNo!=null || cur.kazanan!==m.sonuc.kazanan)return;
                    return {...cur,macNo:fixture.no,senkronDurum:'bekliyor'};
                },undefined,false);
                if(!fixed.committed)throw new Error('Sonuç başka cihazda değişti; fikstür eşlemesi tekrar kontrol edilmeli.');
                m.sonuc=fixed.snapshot.val();
            }
            await macSonucunuIkiAgacaYansit(kategori,macId,m,m.sonuc,fixture);
            alert('Sonuç fikstür ve merkezî ağaçla eşitlendi.');
        }catch(err){alert('Senkron onarılamadı: '+(err?.message||err));}
        finally{aktifSonucIslemleri.delete(lock);}
    }

    async function macDurumuDegistir(kategori,macId,yeniDurum) {
        if(!adminYetkiliMi())return alert('Yönetici yetkisi gerekli.');
        if(!navigator.onLine||!firebaseBagli)return alert('Maç sonuçlarını kesinleştirmek için Firebase çevrimiçi olmalıdır.');
        const lock=kategori+'|'+macId;
        if(aktifSonucIslemleri.has(lock))return;
        aktifSonucIslemleri.add(lock);
        try {
            const ref=db.ref(`maclar/${kategori}/${macId}`);
            const m=await yoneticiMaciniHazirla(kategori,macId);
            if(!m?.hukOkul||!m?.muhOkul)throw new Error('Maç için iki okul bulunamadı.');
            if(yeniDurum==='kapali') {
                if(m.durum!=='acik')throw new Error(`Bu maçın kayıtlı durumu "${String(m.durum||'boş')}" görünüyor. Yalnızca gerçekten açık maç kesinleştirilebilir.`);
                await otomatikSureleriKaydet(kategori,macId);
                const kontrol=(await ref.once('value')).val()||m;
                const fixture=await fiksturEslesmesiniBul(kategori,kontrol.hukOkul,kontrol.muhOkul);
                const sonuc=await macSonucunuHesapla(kategori,macId,kontrol,fixture);
                if(!confirm(`${m.hukOkul}: ${sonuc.puanHuk} puan\n${m.muhOkul}: ${sonuc.puanMuh} puan\n\nGALİP: ${sonuc.kazanan}\nYÖNTEM: ${sonuc.yontem==='puan'?'Jüri puanı':sonuc.yontem==='sure'?'Daha kısa toplam konuşma süresi':'Son savunma (manuel)'}\n\nMaçı kapatıp iki turnuva ağacına kaydetmek istiyor musunuz?`))return;
                const trans=await ref.transaction(cur=>{
                    if(!cur || cur.durum!=='acik' || cur.updatedAt!==kontrol.updatedAt || (cur.sureEsitlik?.updatedAt||0)!==(kontrol.sureEsitlik?.updatedAt||0))return;
                    cur.durum='kapali';cur.closedAt=Date.now();cur.updatedAt=Date.now();cur.version=(cur.version||0)+1;
                    cur.sonuc=sonuc;return cur;
                },undefined,false);
                if(!trans.committed)throw new Error('Maç başka cihazda değişti. Güncel puan ve süreleri kontrol ederek tekrar deneyin.');
                try {
                    await macSonucunuIkiAgacaYansit(kategori,macId,trans.snapshot.val(),sonuc,fixture);
                    alert('Maç kapatıldı. Galip, puan/süre kuralına göre iki ağaçla eşitlendi.');
                }catch(err){alert('Maç KAPATILDI fakat ağaç senkronizasyonu tamamlanamadı: '+(err?.message||err)+'\nYönetici Canlı Panelindeki “Senkronu Onar” düğmesini kullanın.');}
            } else if(yeniDurum==='acik') {
                if(m.durum!=='kapali')return;
                // Merkezî kayıt kesinleşmiş fakat hiçbir resmî fikstüre bağlanmamışsa
                // standart fikstür silme işlemi uygulanmadan güvenle yeniden açılabilir.
                if(m.sonuc && m.sonuc.macNo==null && !m.sonuc.fiksturBaglantisi && !m.fiksturBaglantisi){
                    const [fs,ts]=await Promise.all([
                        db.ref('fikstur/tekSalon_2026_2027').once('value'),turnuvaRef(kategori).child('fiksturSonuclari').once('value')]);
                    const hasFixture=Object.values(fs.val()?.finalizedMatches||{}).some(v=>v?.macId===macId) ||
                       Object.values(ts.val()||{}).some(v=>v?.macId===macId);
                    if(hasFixture)throw new Error('Maçın resmî bir kayıt bağlantısı bulundu. Önce fikstürle eşleştirme/denetim yapılmalı.');
                    if(!confirm('Bu sonuç yalnızca merkezî maç kaydında bulunuyor; resmî fikstüre aktarılmamış. Maçı yeniden açıp merkezî sonucu kaldırmak istiyor musunuz? Jüri puanları silinmeyecek.'))return;
                    const tr=await ref.transaction(cur=>{
                        if(!cur||cur.durum!=='kapali'||cur.updatedAt!==m.updatedAt||cur.sonuc?.macId!==macId||cur.sonuc?.macNo!=null)return;
                        cur.durum='acik';cur.sonuc=null;cur.closedAt=null;cur.updatedAt=Date.now();cur.version=(cur.version||0)+1;
                        return cur;
                    },undefined,false);
                    if(!tr.committed)throw new Error('Maç başka cihazdan değişti; yeniden açma durduruldu.');
                    alert('Maç yeniden açıldı. Jüri kayıtları korundu; merkezî bekleyen sonuç kaldırıldı.');
                    return;
                }
                const fixture=await yoneticiFiksturuCoz(kategori,m);
                const f=await db.ref('fikstur/tekSalon_2026_2027').once('value');
                const fikstur=f.val()||{};
                const eskiGalip=m.sonuc?.kazanan?yoneticiFiksturKazanan(m,m.sonuc,fixture):null;
                const sonrakiOyunlar=sonFiksturMacListesi.filter(item=>
                    item.cat===(kategori==='LİSE'?'lise':'ortaokul') && Number(item.no)>fixture.no &&
                    [item.team1,item.team2].some(ad=>skorEslesmeAnahtari(ad)===skorEslesmeAnahtari(eskiGalip)));
                const bagimliMacVar=sonrakiOyunlar.some(item=>fikstur.winners?.[item.no] || fikstur.finalizedMatches?.[item.no]);
                const bagimliBayVar=Object.values(fikstur.bayDraws||{}).some(ad=>skorEslesmeAnahtari(ad)===skorEslesmeAnahtari(eskiGalip));
                if(bagimliMacVar || bagimliBayVar)
                    throw new Error('Bu galip üzerinden sonraki tur sonucu veya BAY kurası kaydedilmiş. Zincirleme sonuç bozulmasın diye maç otomatik açılamaz.');
                if(!confirm('Maç yeniden açılacak. Kesinleşmiş galip ve bu maça ait ağaç sonuçları temizlenecek. Devam edilsin mi?'))return;
                const fr=await db.ref('fikstur/tekSalon_2026_2027').transaction(cur=>{
                    if(!cur || cur.finalizedMatches?.[fixture.no]?.macId!==macId)return;
                    delete cur.finalizedMatches[fixture.no];
                    if(cur.winners)delete cur.winners[fixture.no];
                    if(cur.noWinnerMatches)delete cur.noWinnerMatches[fixture.no];
                    if(cur.winnerSources)delete cur.winnerSources[fixture.no];
                    cur.updatedAt=Date.now();return cur;
                },undefined,false);
                if(!fr.committed)throw new Error('Fikstürde maç sonucu değişti. Otomatik yeniden açma durduruldu.');
                await turnuvaRef(kategori).transaction(state=>{
                    if(!state?.rounds)return;
                    let changed=false;
                    for(const rr of Object.values(state.rounds))for(const entry of Object.values(rr.matches||{})){
                        if(entry.team2!=='BYE' && okulCiftiEslesiyor(entry.team1,entry.team2,fixture.team1,fixture.team2)){
                            entry.winner='';entry.provisionalWinner='';entry.score1=null;entry.score2=null;
                            if(entry.status==='cift_eleme')entry.status='open';changed=true;
                        }
                    }
                    if(!changed)return;
                    state.revision=(state.revision||0)+1;state.updatedAt=Date.now();return state;
                },undefined,false);
                await turnuvaRef(kategori).child('fiksturSonuclari/'+String(fixture.no)).remove();
                await ref.update({durum:'acik',closedAt:null,sonuc:null,updatedAt:Date.now()});
                alert('Maç yeniden açıldı; ilgili fikstür sonucu silindi.');
            }
        }catch(err){
            const message=String(err?.message||err);
            if(yeniDurum==='kapali' && /eşleşm|f[iİ]kstür|jüri|öğrenci|liste|puan|konuşma süresi|son savunma|okul ad/i.test(message)){
                alert('Standart sonuç kesinleştirme tamamlanamadı: '+message+'\n\nŞimdi tüm maçlarda kullanılabilen, resmî maç numarasıyla eşleştirmeli yönetici sonuç ekranı açılacak.');
                void yoneticiManuelSonucEkraniAc(kategori,macId);
            } else alert('İşlem tamamlanamadı: '+message);
        }
        finally{aktifSonucIslemleri.delete(lock);}
    }


    // V3.14: İsimlere bağımlı olmayan, resmî fikstür numarasını yöneticinin
    // iki takım ve taraf eşleştirmesiyle doğruladığı tekil eşleme katmanı.
    // Farklı adla otomatik birleştirme yapılmaz: ekranda açık teyit gerekir.
    let yoneticiFiksturSecenekleri=[];
    async function yoneticiFiksturSecenekleriniOku(kategori){
        const liste=await puanlamaFiksturMaclariniOku();
        const cat=kategori==='LİSE'?'lise':'ortaokul';
        return liste.filter(x=>x.cat===cat && puanlamaGecerliFiksturMaci(x))
            .sort((a,b)=>Number(a.no)-Number(b.no));
    }
    function yoneticiFiksturTarafiniBul(m,fixture){
        if(skorEslesmeAnahtari(m.hukOkul)===skorEslesmeAnahtari(fixture.team1)&&
           skorEslesmeAnahtari(m.muhOkul)===skorEslesmeAnahtari(fixture.team2))return 'ayni';
        if(skorEslesmeAnahtari(m.hukOkul)===skorEslesmeAnahtari(fixture.team2)&&
           skorEslesmeAnahtari(m.muhOkul)===skorEslesmeAnahtari(fixture.team1))return 'ters';
        return '';
    }
    function yoneticiFiksturBaglantiUret(kategori,m,fixture,yon){
        if(!fixture||!puanlamaGecerliFiksturMaci(fixture)||fixture.cat!==(kategori==='LİSE'?'lise':'ortaokul'))
            throw new Error('Yanlış kategori, boş ya da geçersiz resmî fikstür maçı seçildi.');
        if(!['ayni','ters'].includes(yon))throw new Error('Fikstürün 1. ve 2. takımlarına hangi tarafın karşılık geldiğini seçin.');
        const dogrudan=yoneticiFiksturTarafiniBul(m,fixture);
        if(dogrudan && dogrudan!==yon)throw new Error('Takım adları birebir eşleşiyor fakat seçilen taraf yönü ters.');
        return {no:Number(fixture.no),kategori,yon,team1:fixture.team1,team2:fixture.team2,
            kaynak:dogrudan?'isim_ve_numara':'yonetici_eslestirmesi',onayTarihi:Date.now()};
    }
    function yoneticiFiksturBaglantisiKontrol(b,fixture,kategori){
        if(!b||!fixture||b.kategori!==kategori||Number(b.no)!==Number(fixture.no)||
           !['ayni','ters'].includes(b.yon)||fixture.cat!==(kategori==='LİSE'?'lise':'ortaokul')||
           !puanlamaGecerliFiksturMaci(fixture)||
           skorEslesmeAnahtari(b.team1)!==skorEslesmeAnahtari(fixture.team1)||
           skorEslesmeAnahtari(b.team2)!==skorEslesmeAnahtari(fixture.team2))
           throw new Error('Fikstür karşılaşmasının takımları veya numarası değişmiş. Yeniden eşleştirip onaylayın.');
    }
    function yoneticiFiksturKazanan(m,sonuc,fixture){
        const b=sonuc.fiksturBaglantisi;
        if(b){
            yoneticiFiksturBaglantisiKontrol(b,fixture,sonuc.kategori);
            const hukKazandi=skorEslesmeAnahtari(sonuc.kazanan)===skorEslesmeAnahtari(m.hukOkul);
            const muhKazandi=skorEslesmeAnahtari(sonuc.kazanan)===skorEslesmeAnahtari(m.muhOkul);
            if(!hukKazandi&&!muhKazandi)throw new Error('Sonuçtaki galip, maçın okullarından değil.');
            return b.yon==='ayni' ? (hukKazandi?fixture.team1:fixture.team2) : (hukKazandi?fixture.team2:fixture.team1);
        }
        const yon=yoneticiFiksturTarafiniBul(m,fixture);
        if(!yon)throw new Error('Okul adları fikstürle uyuşmuyor. Önce resmî maç numarasını ve tarafları eşleştirin.');
        if(skorEslesmeAnahtari(sonuc.kazanan)===skorEslesmeAnahtari(m.hukOkul))return m.hukOkul===fixture.team1||m.hukOkul===fixture.team2?m.hukOkul:(yon==='ayni'?fixture.team1:fixture.team2);
        if(skorEslesmeAnahtari(sonuc.kazanan)===skorEslesmeAnahtari(m.muhOkul))return m.muhOkul===fixture.team1||m.muhOkul===fixture.team2?m.muhOkul:(yon==='ayni'?fixture.team2:fixture.team1);
        throw new Error('Galip maçın takım listesinde değil.');
    }
    async function yoneticiFiksturuCoz(kategori,m){
        const b=m.sonuc?.fiksturBaglantisi||m.fiksturBaglantisi;
        if(!b)return fiksturEslesmesiniBul(kategori,m.hukOkul,m.muhOkul);
        const liste=await yoneticiFiksturSecenekleriniOku(kategori);
        const bulunan=liste.filter(x=>Number(x.no)===Number(b.no));
        if(bulunan.length!==1)throw new Error('Kaydedilen resmî maç numarası tekil değil veya fikstürden silinmiş.');
        yoneticiFiksturBaglantisiKontrol(b,bulunan[0],kategori);
        sonFiksturMacListesi=liste;
        return bulunan[0];
    }
    function yoneticiFiksturSeciminiGuncelle(){
        const sel=document.getElementById('manuelFiksturNo'),yon=document.getElementById('manuelFiksturYon'),info=document.getElementById('manuelFiksturBilgi');
        if(!sel||!yon||!info)return;
        const f=yoneticiFiksturSecenekleri.find(x=>String(x.no)===sel.value);
        const m=window.yoneticiSonucAktifMaci;
        if(!f){yon.value='';info.textContent='Fikstür maçı seçilmedi. Resmî ağaca aktarım bekleyecek; merkezî sonuç yine kaydedilebilir.';return;}
        const otomatik=m?yoneticiFiksturTarafiniBul(m,f):'';
        if(otomatik)yon.value=otomatik;
        else if(yon.value!== 'ayni' && yon.value!=='ters')yon.value='';
        info.innerHTML=`<b>Resmî #${Number(f.no)}</b> · ${htmlEscape(f.team1)} / ${htmlEscape(f.team2)}<div style="margin-top:6px">${otomatik?'İki taraf ismen eşleşiyor.':'⚠ İsimler farklı! Hükümet ve muhalefetin resmî fikstürde hangi sırada bulunduğunu ayrıca belirtin.'}</div>`;
    }
    async function yoneticiFiksturSecenekleriniGoster(kategori,m,oncekiBaglanti=null){
        const sel=document.getElementById('manuelFiksturNo');if(!sel)return;
        window.yoneticiSonucAktifMaci=m;
        let liste=[],hata='';
        try{liste=await yoneticiFiksturSecenekleriniOku(kategori);}catch(e){hata=String(e?.message||e);}
        yoneticiFiksturSecenekleri=liste;
        const ilk=liste.filter(f=>okulCiftiEslesiyor(f.team1,f.team2,m.hukOkul,m.muhOkul));
        const target=oncekiBaglanti?.no??(ilk.length===1?ilk[0].no:(m.fiksturNo||''));
        sel.innerHTML='<option value="">— Fikstüre şimdi bağlama (yalnız merkezî kayıt) —</option>'+liste.map(f=>
           `<option value="${Number(f.no)}">#${Number(f.no)} · ${htmlEscape(f.team1)} — ${htmlEscape(f.team2)}</option>`).join('');
        if(target!=='' && liste.some(f=>Number(f.no)===Number(target)))sel.value=String(target);
        const yon=document.getElementById('manuelFiksturYon');if(yon && oncekiBaglanti?.yon)yon.value=oncekiBaglanti.yon;
        yoneticiFiksturSeciminiGuncelle();
        const info=document.getElementById('manuelFiksturYukleme');
        if(info){info.textContent=hata?'Fikstür listesi okunamadı: '+hata:'Kategoriye ait '+liste.length+' resmî maç yüklendi. Maç numarası ve tarafları kontrol edin.';}
    }
    function yoneticiFiksturSecimFormu(){
        return `<div class="kriter-card" style="border-color:#365174"><h3 style="margin:0 0 8px;color:#93c5fd">🔗 Resmî Fikstürle Maç Eşleştir — Tüm Maçlar</h3>
           <p class="sure-hint">Okulların adı farklı yazılmışsa isim eşitliği aranmaz. <b>Resmî maç numarasını</b> seçin, iki tarafın karşılığını belirleyin. Yanlış maçın sonucunu etkilememek için teyit zorunludur.</p>
           <label class="puanlama-etiket">Resmî fikstürdeki maç</label>
           <select id="manuelFiksturNo" onchange="document.getElementById('manuelFiksturYon').value='';yoneticiFiksturSeciminiGuncelle()"><option value="">Yükleniyor…</option></select>
           <div id="manuelFiksturBilgi" class="puanlama-bilgi"></div>
           <label class="puanlama-etiket">Hükümet okulumuz resmî fikstürde hangi takım?</label>
           <select id="manuelFiksturYon"><option value="">Tarafları doğrulayın…</option><option value="ayni">1. takım (Hükümet → 1. takım)</option><option value="ters">2. takım (Hükümet → 2. takım)</option></select>
           <label style="display:flex;gap:9px;align-items:flex-start;font-size:12px"><input type="checkbox" id="manuelFiksturOnay" style="width:auto;margin:2px 0 0"><span>Seçtiğim <b>maç numarasının</b>, iki okulun ve <b>takım yönünün</b> doğru olduğunu resmî fikstür/tutanak üzerinden kontrol ettim.</span></label>
           <div id="manuelFiksturYukleme" class="sure-hint">Fikstür karşılaşmaları okunuyor…</div></div>`;
    }
    function yoneticiFiksturFormDegeriniOku(kategori,m){
        const no=document.getElementById('manuelFiksturNo')?.value||'';
        if(!no)return {fixture:null,baglanti:null};
        const fixture=yoneticiFiksturSecenekleri.find(x=>String(x.no)===no);
        if(!fixture)throw new Error('Seçilen maç numarası resmî fikstürde artık bulunmuyor. Listeyi yenileyin.');
        if(yoneticiFiksturSecenekleri.filter(x=>String(x.no)===no).length!==1)
            throw new Error('Aynı kategoride bu maç numarası birden fazla kullanılmış. Resmî fikstürü kontrol edin; otomatik eşleme yapılmaz.');
        if(!document.getElementById('manuelFiksturOnay')?.checked)throw new Error('Maç numarasını ve takım eşleşmesini doğrulama kutusuyla onaylayın.');
        const yon=document.getElementById('manuelFiksturYon')?.value;
        const baglanti=yoneticiFiksturBaglantiUret(kategori,m,fixture,yon);
        return {fixture,baglanti};
    }
    async function yoneticiFiksturCakismaKontrol(kategori,macId,fixture,kazananResmi){
        if(!fixture)return;
        const [fixSnap,macSnap]=await Promise.all([
          db.ref('fikstur/tekSalon_2026_2027').once('value'),db.ref('maclar/'+kategori).once('value')]);
        const fix=fixSnap.val()||{};
        const other=fix.finalizedMatches?.[fixture.no];
        if(other && other.macId!==macId)throw new Error('Bu resmî maç numarası zaten başka bir maç kimliğiyle KESİNLEŞTİRİLMİŞ. Yanlış maçın üzerine yazılmadı.');
        if(other && other.kazanan && skorEslesmeAnahtari(other.kazanan)!==skorEslesmeAnahtari(kazananResmi))
          throw new Error('Aynı maç numarasında başka bir kesin galip bulunuyor.');
        const onceki=fix.winners?.[fixture.no];
        if(onceki&&skorEslesmeAnahtari(onceki)!==skorEslesmeAnahtari(kazananResmi))throw new Error('Resmî fikstürde başka galip kayıtlı. Otomatik üzerine yazılmadı.');
        if(fix.noWinnerMatches?.[fixture.no])throw new Error('Bu resmî karşılaşmaya çift eleme işlenmiş; üzerine galip kaydedilemez.');
        const diger=[];
        macSnap.forEach(c=>{const v=c.val()||{};if(c.key!==macId && v.durum==='kapali' &&
           Number(v.sonuc?.macNo||v.fiksturBaglantisi?.no||0)===Number(fixture.no))diger.push(c.key);});
        if(diger.length)throw new Error('Başka bir kapalı maç aynı resmî maç numarasına bağlı. Çift kayıt engellendi.');
    }
    // V3.13 — Kullanıcının onayladığı sonuçları, jüri kayıtlarını bozmadan
    // ve nedenini arşivleyerek kaydeden yönetici işlemleri.
    // HTML'deki yönetici şifresi Firebase yetkilendirmesinin yerini tutmaz.
    let manuelSonucCalisiyor=false;
    function yoneticiManuelPencereKapat(){
        document.getElementById('yoneticiManuelSonucHost')?.remove();
        window.yoneticiSonucAktifMaci=null;
    }
    function yoneticiManuelToplamDegisti(){
        const h=document.getElementById('manuelPuanHuk')?.value?.trim()||'';
        const m=document.getElementById('manuelPuanMuh')?.value?.trim()||'';
        const kaz=document.getElementById('manuelKazanan');
        if(kaz&&h!==''&&m!==''&&/^\d+$/.test(h)&&/^\d+$/.test(m)){
            if(Number(h)>Number(m))kaz.value='huk';
            if(Number(m)>Number(h))kaz.value='muh';
        }
    }
    async function yoneticiManuelSonucEkraniAc(kategori,macId){
        if(!adminYetkiliMi())return alert('Maç sonuçlarını kesinleştirmek için yönetici girişi gerekir.');
        if(!navigator.onLine||!firebaseBagli)return alert('Maç sonucunu kaydetmek için Firebase bağlantısı gerekiyor.');
        yoneticiManuelPencereKapat();
        try{
            const m=await yoneticiMaciniHazirla(kategori,macId);
            if(m.durum!=='acik')return alert('Bu maç zaten kapalı veya iptal edilmiş. Kayıtlı sonucu değiştirmek için önce yönetici panelinden maçı yeniden açın.');
            if(!m.hukOkul||!m.muhOkul)return alert('Maçın her iki okulu belirtilmelidir.');
            const [pSnap,oSnap]=await Promise.all([
                db.ref('puanlar/'+kategori).once('value'),db.ref('okullar/'+kategori).once('value')
            ]);
            const puanlar=snapshotKayitlariniTekillestir(pSnap);
            const okullar=puanlamaRosteriGetir(oSnap);
            const denetim=macTamamlamaOzeti(puanlar,macId,m,okullar);
            const varsayilanH=denetim.ready?denetim.toplamlar[m.hukOkul]:'';
            const varsayilanM=denetim.ready?denetim.toplamlar[m.muhOkul]:'';
            const ph=varsayilanH;
            const pm=varsayilanM;
            const puanKatsayi=puanlar.filter(v=>kayitMacId(v)===macId).length;
            const sorunlar=denetim.sorunlar.slice(0,6);
            const host=document.createElement('div');host.id='yoneticiManuelSonucHost';
            document.body.appendChild(host);
            host.innerHTML=`<div class="sure-modal-bg" role="dialog" aria-modal="true" aria-label="Yönetici onaylı maç sonucu">
              <div class="sure-modal-card" style="width:min(770px,98vw)">
                <h2>✏ Yönetici · Puan Gir ve Sonucu Kesinleştir</h2>
                <div class="puanlama-bilgi"><b>${htmlEscape(m.hukOkul)} — ${htmlEscape(m.muhOkul)}</b>
                  <div>${htmlEscape(kategori)} · Jüri kayıtları: ${puanKatsayi} · 3/3 kontrolü: <b>${denetim.ready?'TAMAM':'EKSİK / UYUŞMUYOR'}</b></div></div>
                ${!denetim.ready?`<div class="puanlama-bilgi hata">Normal kesinleştirmeyi durduran kontroller:
                    ${sorunlar.length?'<div>'+sorunlar.map(x=>htmlEscape(x)).join('<div></div>')+'</div>':'<div>Jüri veya öğrenci kadrosu henüz tamamlanmadı.</div>'}
                    <div style="margin-top:7px">Bu ekrandaki yönetici kararı jüri puanlarını değiştirmez; önceki maç durumu arşivlenir.</div></div>`:''}
                <label class="puanlama-etiket" for="manuelPuanHuk">${htmlEscape(m.hukOkul)} — toplam puan</label>
                <input type="number" id="manuelPuanHuk" min="0" max="100000" step="1" value="${ph}" oninput="yoneticiManuelToplamDegisti()" placeholder="Puan yoksa boş bırakın">
                <label class="puanlama-etiket" for="manuelPuanMuh">${htmlEscape(m.muhOkul)} — toplam puan</label>
                <input type="number" id="manuelPuanMuh" min="0" max="100000" step="1" value="${pm}" oninput="yoneticiManuelToplamDegisti()" placeholder="Puan yoksa boş bırakın">
                <p class="sure-hint">İki toplamı da yazın veya ikisini de boş bırakıp puansız sonuç kaydedin. Puanlar eşit değilse galip yüksek puanlı okul olmalıdır.</p>
                <label class="puanlama-etiket" for="manuelKazanan">Galip okul</label>
                <select id="manuelKazanan"><option value="">Galibi seçin</option>
                    <option value="huk">${htmlEscape(m.hukOkul)}</option>
                    <option value="muh">${htmlEscape(m.muhOkul)}</option></select>
                ${yoneticiFiksturSecimFormu()}
                <label class="puanlama-etiket" for="manuelSonucGerekce">Yönetici notu (isteğe bağlı)</label>
                <textarea id="manuelSonucGerekce" rows="3" placeholder="İsterseniz kısa bir not yazabilirsiniz."></textarea>
                <label style="display:flex;align-items:center;gap:10px;margin:12px 0;font-size:12px"><input id="manuelSonucOnay" type="checkbox" style="width:auto;margin:0">
                     Galip okulu ve girdiğim puanları kontrol ettim; sonucu kesinleştirmeyi onaylıyorum.</label>
                <button id="manuelSonucKaydetBtn" class="btn" style="background:#0f766e" onclick="yoneticiManuelSonucKaydet('${kategori}','${macId}')">✓ Onaylı Sonucu Firebase'e Kaydet</button>
                <button class="btn" onclick="yoneticiManuelPencereKapat()">Vazgeç</button>
              </div></div>`;
            yoneticiManuelToplamDegisti();
            await yoneticiFiksturSecenekleriniGoster(kategori,m,m.fiksturBaglantisi||m.sonuc?.fiksturBaglantisi);
        }catch(err){yoneticiManuelPencereKapat();alert('Sonuç ekranı açılamadı: '+String(err?.message||err));}
    }
    async function yoneticiManuelSonucKaydet(kategori,macId){
        if(manuelSonucCalisiyor)return;
        if(!adminYetkiliMi()||!navigator.onLine||!firebaseBagli)return alert('Çevrimiçi yönetici girişi gerekir.');
        const hs=document.getElementById('manuelPuanHuk')?.value?.trim()??'';
        const ms=document.getElementById('manuelPuanMuh')?.value?.trim()??'';
        const taraf=document.getElementById('manuelKazanan')?.value;
        const gerekce=puanMetniNormalize(document.getElementById('manuelSonucGerekce')?.value||'');
        const kabul=document.getElementById('manuelSonucOnay')?.checked;
        if(!taraf||!['huk','muh'].includes(taraf))return alert('Galip okul seçilmelidir.');
        
        if(!kabul)return alert('Sonuç doğrulama kutusunu işaretlemeniz gerekir.');
        if((hs==='')!==(ms===''))return alert('İki toplamı da yazın veya ikisini de boş bırakın.');
        const sayisal=hs!=='';
        if(sayisal&&(!/^\d+$/.test(hs)||!/^\d+$/.test(ms)||!Number.isSafeInteger(Number(hs))||!Number.isSafeInteger(Number(ms))||Number(hs)>100000||Number(ms)>100000))
            return alert('Puanlar 0–100000 aralığında tam sayı olmalıdır.');
        const ph=sayisal?Number(hs):null,pm=sayisal?Number(ms):null;
        if(sayisal&&ph!==pm&&taraf!==(ph>pm?'huk':'muh'))return alert('Galip, yüksek puanlı okul olmalıdır. Puanları veya seçimi kontrol edin.');
        manuelSonucCalisiyor=true;
        const btn=document.getElementById('manuelSonucKaydetBtn');if(btn){btn.disabled=true;btn.textContent='Kaydediliyor…';}
        const lock=kategori+'|'+macId;
        if(aktifSonucIslemleri.has(lock)){manuelSonucCalisiyor=false;if(btn){btn.disabled=false;btn.textContent='✓ Onaylı Sonucu Firebase\'e Kaydet';}return alert('Bu maçta başka bir sonuç işlemi sürüyor.');}
        aktifSonucIslemleri.add(lock);
        try{
            const m=await yoneticiMaciniHazirla(kategori,macId);
            if(m.durum!=='acik')throw new Error('Maç başka bir cihazda kapatılmış veya iptal edilmiş.');
            const kazanan=taraf==='huk'?m.hukOkul:m.muhOkul;
            const maglup=taraf==='huk'?m.muhOkul:m.hukOkul;
            // Eşleşme adlarla bulunmak zorunda değil. Yöneticinin bu ekranda
            // seçtiği resmî maç numarası ve takım yönü esas alınır.
            const {fixture,baglanti}=yoneticiFiksturFormDegeriniOku(kategori,m);
            const fiksturKazanan=fixture?yoneticiFiksturKazanan(m,{kazanan,kategori,fiksturBaglantisi:baglanti},fixture):null;
            if(fixture)await yoneticiFiksturCakismaKontrol(kategori,macId,fixture,fiksturKazanan);
            const eslesmeHata=fixture?'':'Resmî maç numarası seçilmedi. Sonuç merkezî olarak kaydedilecek; fikstür eşitlemesi bekleyecek.';
            const warn=fixture?'Resmî fikstür ve merkezî turnuva ağacına da aktarılacak.':
                'DİKKAT: Fikstürde eşleşme bulunamadı. Maç sonucu merkezi Firebase maç kaydında KAPALI olarak tutulacak, ancak resmi turnuva ağacına aktarılmayacak.\n'+eslesmeHata;
            if(!confirm(`YÖNETİCİ SONUÇ ONAYI\n\n${m.hukOkul}: ${sayisal?ph:'Belirtilmedi'}\n${m.muhOkul}: ${sayisal?pm:'Belirtilmedi'}\nGALİP: ${kazanan}\nNOT: ${gerekce||"Yönetici onayı"}\n\n${warn}\n\nMevcut jüri kayıtları silinmeyecek. Sonucu kesinleştirelim mi?`))return;
            // Her iki takımın önceki durumları ve tüm bu maça ait ham jüri kayıtları
            // sunucuya arşivlenmeden kapatma yapılmaz.
            const pSnap=await db.ref('puanlar/'+kategori).once('value');
            const raw=yoneticiMacaAitHamPuanlar(pSnap,macId);
            const sonuc={kazanan,maglup,yontem:sayisal?'yonetici_onayli_puan':'yonetici_karari',
                gerekce:gerekce||"Yönetici onayı",puanHuk:ph,puanMuh:pm,macNo:fixture?.no||null,kategori,macId,
                sureHuk:m.sureEsitlik?.hukSaniye??null,sureMuh:m.sureEsitlik?.muhSaniye??null,
                createdAt:Date.now(),senkronDurum:fixture?'bekliyor':'fikstur_eslesme_gerekli',
                fiksturBaglantisi:baglanti,fiksturKazanan,
                yoneticiIstisnasi:true,puanKayitSayisi:Object.keys(raw).length,
                kaynak:'yonetici_onayli_sonuc'};
            const auditPath=`arsiv/yoneticiKararlari/${kategori}/${Date.now()}_${macId}_resmi_sonuc`;
            await db.ref(auditPath).set({kategori,macId,mac:{...m},sonuc,
                oncekiPuanKayitlari:raw,fiksturEslesmeHatasi:eslesmeHata,
                islemDurumu:'hazirlandi',createdAt:firebase.database.ServerValue.TIMESTAMP});
            const ref=db.ref(`maclar/${kategori}/${macId}`);
            const applied=await ref.transaction(cur=>{
                if(!cur || cur.durum!=='acik'||cur.updatedAt!==m.updatedAt||
                    skorEslesmeAnahtari(cur.hukOkul)!==skorEslesmeAnahtari(m.hukOkul)||
                    skorEslesmeAnahtari(cur.muhOkul)!==skorEslesmeAnahtari(m.muhOkul))return;
                cur.durum='kapali';cur.closedAt=Date.now();cur.updatedAt=Date.now();
                cur.version=(cur.version||0)+1;cur.sonuc=sonuc;
                if(baglanti){cur.fiksturBaglantisi=baglanti;cur.fiksturNo=Number(fixture.no);}
                return cur;
            },undefined,false);
            if(!applied.committed)throw new Error('Maç başka cihazda değişti; sonuç işlenmedi. Lütfen yeniden açıp kontrol edin.');
            try{await db.ref(auditPath).update({islemDurumu:'mac_kapatildi',closedAt:firebase.database.ServerValue.TIMESTAMP});}
            catch(e){console.warn('Denetim kapanış durum bilgisi yazılamadı:',e);}
            let synced=false;
            if(fixture){
                try{await macSonucunuIkiAgacaYansit(kategori,macId,applied.snapshot.val(),sonuc,fixture);synced=true;}
                catch(e){console.error('Onaylı sonuç ağaca eşitlenemedi:',e);eslesmeHata=String(e?.message||e);}
            }
            yoneticiManuelPencereKapat();
            alert(synced?'✅ Maçın onaylı sonucu ve galibi resmî fikstüre kaydedildi. Jüri puanları korundu.':
                '✅ Maç sonucu merkezi Firebase kaydına KESİNLEŞTİRİLDİ. Ancak resmî fikstüre aktarım henüz tamamlanmadı. Yönetici panelinde Senkronu Onar seçeneğini kontrol edin.\nAyrıntı: '+(eslesmeHata||'Fikstürde eşleşme yok.'));
        }catch(err){alert('Resmî sonuç kaydedilemedi: '+String(err?.message||err));}
        finally{aktifSonucIslemleri.delete(lock);manuelSonucCalisiyor=false;if(btn&&btn.isConnected){btn.disabled=false;btn.textContent='✓ Onaylı Sonucu Firebase\'e Kaydet';}}
    }
    async function yoneticiFiksturSonucEslestirEkraniAc(kategori,macId){
        if(!adminYetkiliMi()||!navigator.onLine||!firebaseBagli)return alert('Çevrimiçi yönetici girişi gerekir.');
        yoneticiManuelPencereKapat();
        try{
            const m=await yoneticiMaciniHazirla(kategori,macId);
            if(m.durum!=='kapali'||!m.sonuc?.kazanan)return alert('Önce sonuç kaydedilmiş bir maç seçin.');
            const host=document.createElement('div');host.id='yoneticiManuelSonucHost';document.body.appendChild(host);
            host.innerHTML=`<div class="sure-modal-bg" role="dialog" aria-modal="true"><div class="sure-modal-card" style="width:min(760px,98vw)">
                <h2>🔗 Kapanmış Maçı Resmî Fikstürle Eşleştir</h2>
                <div class="puanlama-bilgi">${htmlEscape(m.hukOkul)} — ${htmlEscape(m.muhOkul)}<div>Kaydedilmiş galip: <b>${htmlEscape(m.sonuc.kazanan)}</b>. Bu işlem <b>puanı, galibi, jüri kayıtlarını değiştirmez</b>; resmî maç numarası ve takım adları eşleştirilir.</div></div>
                ${yoneticiFiksturSecimFormu()}
                <label class="puanlama-etiket">Eşleştirme gerekçesi</label><textarea id="manuelBaglantiGerekce" rows="2" placeholder="Ör. Fikstürde okulun kısa adı kullanılmıştır; 12. maç tutanağı ile doğrulandı."></textarea>
                <button id="manuelBaglantiKaydetBtn" class="btn" style="background:#0f766e" onclick="yoneticiKapaliMacFikstureBagla('${kategori}','${macId}')">✓ Eşleştir ve Resmî Ağaca Aktar</button>
                <button class="btn" onclick="yoneticiManuelPencereKapat()">Vazgeç</button>
            </div></div>`;
            await yoneticiFiksturSecenekleriniGoster(kategori,m,m.sonuc.fiksturBaglantisi||m.fiksturBaglantisi);
        }catch(err){yoneticiManuelPencereKapat();alert('Fikstür eşleştirme ekranı açılamadı: '+String(err?.message||err));}
    }
    async function yoneticiKapaliMacFikstureBagla(kategori,macId){
        if(!adminYetkiliMi()||!firebaseBagli)return alert('Yönetici ve Firebase bağlantısı gerekli.');
        const lock=kategori+'|'+macId;
        if(aktifSonucIslemleri.has(lock))return;
        aktifSonucIslemleri.add(lock);
        const btn=document.getElementById('manuelBaglantiKaydetBtn');if(btn)btn.disabled=true;
        try{
            const m=await yoneticiMaciniHazirla(kategori,macId);
            if(m.durum!=='kapali'||!m.sonuc?.kazanan)throw new Error('Maç kapalı ve galibi kayıtlı olmalıdır.');
            const {fixture,baglanti}=yoneticiFiksturFormDegeriniOku(kategori,m);
            if(!fixture)throw new Error('Resmî fikstür maç numarasını seçin.');
            const gerekce=puanMetniNormalize(document.getElementById('manuelBaglantiGerekce')?.value||'');
            if(gerekce.length<12)throw new Error('Eşleştirme gerekçesi en az 12 karakter olmalı.');
            if(m.sonuc.macNo!=null&&Number(m.sonuc.macNo)!==Number(fixture.no))
                throw new Error('Sonuç zaten farklı bir maç numarasıyla kayıtlı. Önce çelişkiyi inceleyin; otomatik taşımaya izin verilmez.');
            const sonuc={...m.sonuc,fiksturBaglantisi:baglanti,macNo:Number(fixture.no),senkronDurum:'bekliyor',fiksturKazanan:null};
            sonuc.fiksturKazanan=yoneticiFiksturKazanan(m,sonuc,fixture);
            await yoneticiFiksturCakismaKontrol(kategori,macId,fixture,sonuc.fiksturKazanan);
            if(!confirm(`RESMÎ FİKSTÜR EŞLEŞTİRME ONAYI\n\nMerkez: ${m.hukOkul} — ${m.muhOkul}\nResmî #${fixture.no}: ${fixture.team1} — ${fixture.team2}\nResmî galip: ${sonuc.fiksturKazanan}\nGerekçe: ${gerekce}\n\nJüri puanları ve sonuç değerleri KORUNACAK. Devam mı?`))return;
            const auditPath=`arsiv/yoneticiKararlari/${kategori}/${Date.now()}_${macId}_fikstur_eslestirme`;
            await db.ref(auditPath).set({kategori,macId,oncekiSonuc:m.sonuc,baglanti,gerekce,
                islem:'kapali_mac_eslestirme',createdAt:firebase.database.ServerValue.TIMESTAMP});
            const applied=await db.ref(`maclar/${kategori}/${macId}`).transaction(cur=>{
                if(!cur||cur.durum!=='kapali'||cur.updatedAt!==m.updatedAt||
                   cur.sonuc?.kazanan!==m.sonuc.kazanan||
                   Number(cur.sonuc?.macNo||0)!==Number(m.sonuc.macNo||0))return;
                cur.sonuc=sonuc;cur.fiksturBaglantisi=baglanti;cur.fiksturNo=Number(fixture.no);
                cur.updatedAt=Date.now();cur.version=(cur.version||0)+1;return cur;
            },undefined,false);
            if(!applied.committed)throw new Error('Maç verisi başka cihazdan değişmiş. Yeniden kontrol edin.');
            let err='';try{await macSonucunuIkiAgacaYansit(kategori,macId,applied.snapshot.val(),sonuc,fixture);}catch(e){err=String(e?.message||e);}
            yoneticiManuelPencereKapat();
            alert(err?'Maç numarası ve eşleştirme kaydedildi; ancak resmî ağaç senkronu tamamlanamadı: '+err:'✅ Kayıtlı maç sonucu, ad farklılığı olmadan resmî fikstüre aktarıldı.');
        }catch(err){alert('Eşleştirme yapılamadı: '+String(err?.message||err));}
        finally{aktifSonucIslemleri.delete(lock);if(btn?.isConnected)btn.disabled=false;}
    }

    async function yoneticiMacSayaclariniSifirla(kategori,macId){
        if(!adminYetkiliMi()||!navigator.onLine||!firebaseBagli)return alert('Çevrimiçi yönetici yetkisi gerekiyor.');
        try{
            const m=await yoneticiMaciniHazirla(kategori,macId);
            if(m.durum==='kapali'||m.durum==='iptal')return alert('Kapalı veya iptal edilmiş maçın sayaçları sıfırlanmaz.');
            if(!confirm(`${m.etiket||macEtiketi(m.hukOkul,m.muhOkul)}\n\nBu maçtaki tüm öğrencilerin ortak 6 dakikalık jüri sayaçları sıfırlanacak. Girilmiş jüri puanları ve maç durumu değişmeyecek. Devam edilsin mi?`))return;
            await db.ref(`maclar/${kategori}/${macId}/konusmaSayaclari`).remove();
            toastGoster('Maçın ortak jüri sayaçları sıfırlandı.','success');
        }catch(err){alert('Sayaçlar sıfırlanamadı: '+(err?.message||err));}
    }

    async function yedekVerisiniGetir(kategori) {
        const [o,p,m,t,f]=await Promise.all([db.ref('okullar/'+kategori).once('value'),db.ref('puanlar/'+kategori).once('value'),db.ref('maclar/'+kategori).once('value'),db.ref('turnuva/'+kategori).once('value'),db.ref('fikstur/tekSalon_2026_2027').once('value')]);
        return {meta:{appVersion:APP_VERSION,kategori,createdAt:new Date().toISOString()},okullar:o.val()||{},puanlar:p.val()||{},maclar:m.val()||{},turnuva:t.val()||{},fiksturOrtak:f.val()||{}};
    }

    async function yedekJsonIndir() {
        try { const data=await yedekVerisiniGetir(secimler.kategori); const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json;charset=utf-8'}); const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=`Munazara_Yedek_${secimler.kategori}_${new Date().toISOString().replace(/[:.]/g,'-')}.json`;document.body.appendChild(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),1000);} catch(err){alert('Yedek indirilemedi: '+(err?.message||err));}
    }

    async function firebaseArsivYedegiAl(sessiz=false, etiket='manuel') {
        try { const data=await yedekVerisiniGetir(secimler.kategori); const key=`${Date.now()}_${etiket}`; await db.ref(`arsiv/tamYedek/${secimler.kategori}/${key}`).set(data); if(!sessiz)alert('Firebase arşiv yedeği oluşturuldu.'); } catch(err){if(!sessiz)alert('Arşiv yedeği oluşturulamadı: '+(err?.message||err));}
    }

    
