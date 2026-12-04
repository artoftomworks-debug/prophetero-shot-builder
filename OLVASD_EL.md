# Prophetero Shot Builder

Windows alatt a `START_SHOT_BUILDER.cmd` indítja el a háttérben az Alkotótársat és megnyitja a böngészőt. A konzol indítás után bezárul. Node.js 22 vagy újabb kell. A `START_SHOT_BUILDER.cmd --diagnostic` látható diagnosztikai módot indít. A **ComfyUI és recept → Alkotótárs leállítása** gombbal bezárható a háttérben futó Alkotótárs. A ComfyUI külön fut.

Az első indításkor a **ComfyUI és recept** részben add meg a helyi ComfyUI címét és a tényleges kimeneti mappájának teljes útvonalát, majd kattints a **Mappa mentése** gombra. A cím alapból `http://127.0.0.1:8188`. A mappa az Explorerhez, a Lomtárhoz, a hangátvezetéshez, a vágási előnézethez és az összefűzéshez kell.

1. Húzz be egy PNG, JPG vagy WebP kezdőképet (vagy kattints a kiválasztáshoz), majd írd le, mi maradjon meg, és mi változzon.
2. Kattints a **Két próba előkészítése** gombra. A két, szerkeszthető terv ugyanazzal a seeddel indul. Az alapértelmezés H3, 384p, 3 másodperc.
3. Ha a helyi ComfyUI fut a megadott címen, és megvannak a választott H3/LTX workflow modelljei és bővítményei, a **Próba indítása** elküldi a tervet. A felület külön jelzi az elérhetetlen ComfyUI-t és a hiányzó összetevőket. A ComfyUI indítása vagy a cím javítása után kattints a **Kapcsolat ellenőrzése** gombra. A megnyitott tervek megmaradnak. A terv elkészítése ComfyUI nélkül is működik, és JSON-ba menthető.
4. A két lejátszóban megnézheted az elkészült próbákat, vagy behúzhatsz egy-egy MP4/WebM videót közvetlenül a két lejátszóba. Külön válaszd ki, melyikből maradjon meg a látvány, és melyikből a kamera. A következő tervezés a legutóbbi döntést használja. Az indoklás visszaolvasható a helyi döntéslistából, és a következő terv promptjába is bekerül.

A tervező beépített magyar és angol kulcsszavakból, a megadott leírásból és az előző döntésből dolgozik. Az angol prompt keretszövege mellett a rendezői kérés eredeti nyelven szerepel. A kész videó a ComfyUI kimeneti mappájában az ArtofTomworks / H3_CineDirector vagy LTX_CineDirector almappába kerül. A kész próba alatt a **Megnyitás Explorerben** pontosan az MP4-et jelöli ki. A **Lomtárba** gomb megerősítés után a Windows Lomtárába teszi az adott próbát. Haladó használatnál a PROPHETERO_COMFY_OUTPUT környezeti változó indításkor felülírhatja az elmentett mappát. Az alkotótárs a futó próbák hivatkozásait a munkamenetben, a döntéseket pedig a böngészőben tárolja. A galéria és a Hub adataihoz az app nem kapcsolódik.

A csomag a CineDirector meglévő H3 és LTX workflow-jait használja. A licenc az `engine/LICENSE.txt` fájlban olvasható.


 
## Magyar és angol felület · helyi MI

A fejlécben válthatsz magyar és angol között. A **Fordítás angolra** a két rendezői mezőből ad szerkeszthető angol javaslatot. A próbakártyán a kész promptot külön is lefordíthatod. A **Rendezői javaslatot kérek** a leírt jelenethez ajánl egy konkrét változtatást. A javaslatot átnézheted, majd hozzáadhatod ahhoz, amit változtatnál.
 
A fordításhoz és a javaslathoz futó Ollama és már telepített helyi modell kell. A Helyi MI beállításai alatt a lista frissíthető és a modell kiválasztható. Az app csak a kérés szövegét küldi a helyi Ollamának. A kezdőkép, a videó és a fájl útvonala nem része a kérésnek.

 
## Közös indítás és élő előnézet

A **Mindkét próba sorba állítása** A, majd B sorrendben küldi be a két próbát a ComfyUI-nak. Mindkettőnek külön állapota és **Próba leállítása** gombja van. Ha a motor küld mintavételi képkockát, a kártyán megjelenik az élő előnézet. A köztes mintavételi kép eltérhet a kész videótól.
 
A leállítás a ComfyUI célzott feladatleállítását igényli. Régebbi motor esetén az Alkotótárs jelzi, ha ez hiányzik. A gomb nem üríti a közös sort.

 
Az LTX méretei 64 pixeles, a H3 méretei 32 pixeles lépésekre igazodnak. Az 1080p körüli fokozat tényleges mérete a képarányt és a modell határát követi. A kártya a sorba állítás után kiírja a kért generálási méretet.

 
## Legutóbbi próbák és folytatás

A **Legutóbbi próbák** listája az innen indított új próbákat és receptjeiket a helyi gépen megőrzi az Alkotótárs újraindítása után is. Régebbi MP4-et továbbra is behúzhatsz a próbakártyára. A felvételi recept a próba előnézetéből nyitható meg. Az eredeti kezdőkép linkje a ComfyUI-ban megmaradt feltöltött fájlt használja.
 
A **Folytasd innen** a kiválasztott klip utolsó képkockáját teszi kiindulóponttá, átveszi a felvételi beállításokat, és az új snitthez friss seedet használ. Az **Ettől a képkockától** a lejátszóban éppen megállított képet használja. Az Alkotótárs a kiválasztott kezdőképet megmutatja a prompt mellett. A **Következő snitt indítása** egy klipet állít sorba. A **Két változat kipróbálása** előkészíti az összehasonlítható A és B terveket.

Az Alkotótárs automatikusan megőrzi az utolsó munkamenet kezdőképét, rendezői szövegét, próbakártyáit és az innen sorba állított próbák azonosítóit. Az újraindított alkalmazás ezekről a próbákról újra lekéri az állapotot. A munkamenet mentése ettől a verziótól indul. A korábbi, már naplózott videók továbbra is a Legutóbbi próbákban érhetők el. A behúzott saját videó fájlja a helyén marad, és újra megnyitható onnan.

A kész próba elkészítési ideje a videó alatt és a Legutóbbi próbákban látszik, ha rendelkezésre áll. A sorban töltött idő külön jelenik meg.

Folytatáskor az **Előző prompt** lenyitható. Az **Átveszem és szerkesztem** átmásolja a korábbi szöveget, és megtartja az újonnan beírt részt is. A rövid időn belüli bezárás esetére a beírt szövegnek a böngészőben is van helyi mentése.

### Hang továbbvitele a következő snittbe

A Legutóbbi próbákból vagy egy elkészült próbakártyáról folytatott snittnél a **Háttérhang továbbvitele** a lejátszóban megállított pont előtti legfeljebb két másodpercet veszi át. A **Folytasd innen** közben továbbra is az utolsó képkockát adja a képhez. Ha a lejátszó még a legelején áll, az utolsó képkocka előtti hangrészletet használja. A **Teljes hang továbbvitele** a folytatáshoz választott képkocka előtti, legfeljebb egy másodpercnyi kevert hangot viszi át. Az **Új hang** a frissen készített klip saját hangsávját használja.

A háttér módhoz állítsd meg a videót egy tiszta háttérhangos rész végén. A program a kiválasztott hangrészletet keveri át, a felvételbe kevert beszédet és zenét is beleértve. Az átvezetéshez a helyi ComfyUI kimenetéből megnyitható MP4 és FFmpeg kell. Az Alkotótárs a ComfyUI Windowsos Python-környezetében is keresi az FFmpeg-et. Más telepítésnél a PATH vagy a PROPHETERO_FFMPEG változó adhatja meg a helyét. Az átvezetett videó az eredeti mellett, hangatvezetes végződéssel készül el. Az Explorer gomb ezt a változatot jelöli ki.

### Klipek összefűzése

A **Legutóbbi próbák → Klipek összefűzése** panelen adj hozzá 2–12 elkészült klipet, majd a Fel és Le gombokkal állítsd be a lejátszási sorrendet. Az **Összefűzés MP4-be** után az eredmény helyben lejátszható, letölthető és megnyitható az Explorerben. Az Alkotótárs a sorrendet és az utolsó exportot a munkamenettel együtt menti.

A kész MP4 a ComfyUI kimenetén belül az ArtofTomworks/Alkototars_Exportok mappába kerül. Az első klip képarányát használja és megtartja a klipek hangsávját. Az eltérő arányú klipek szükség szerint fekete szegélyt kapnak.

Az **Elsötétítés a végén** beállításnál választhatsz 1–3 másodpercet vagy megadhatod a pontos kezdőpontot másodpercben. Az előnézetben állítsd meg a videót a kívánt helyen, kattints a **Sötétítés innen** gombra, majd exportálj újra. A hang halkítási idejét külön állíthatod.

A **Vágás pontosítása** panelen válassz két szomszédos snittet. A **Javasolj vágást** a találkozás körüli képkockák fényességét és mozgásváltozását hasonlítja össze. Az eredeti és a javasolt részlet külön lejátszható. Ha tetszik az eredmény, kattints a **Javaslat alkalmazása** gombra. Kézzel is levághatsz legfeljebb 24 képkockát az első snitt végéből és a második elejéből, majd a **Nézd meg az átmenetet** gombbal összevetheted az eredetivel. A képkockaszám az export 24 képkocka/másodperces idővonalára vonatkozik. A kép és a hang együtt rövidül az összefűzött MP4-ben.

Az **Új projekt** gomb kiüríti a jelenlegi munkalapot, beleértve a kezdőképet, a promptokat, a próbaterveket és az összefűzési listát. A korábbi próbák a Legutóbbi próbákban elérhetők, az exportált MP4-ek a kimeneti mappában maradnak. A ComfyUI címe, a nyelv és a megjegyzett döntések megmaradnak.

A **Mit tartson meg a kezdőképből?** listán több részletet is kijelölhetsz. Az Alkotótárs mindkét próba, illetve az egysnittes folytatás indításakor hozzáadja az aktuális választást a modellnek küldött prompthoz. A szabad szöveges **Mi maradjon meg?** mezővel pontosíthatod a kérést. A kijelölések a munkamenetben és az elkészült próbák receptjében is megmaradnak.

A **Javasolj jobb kezdőképet** a megállított képkocka előtti legfeljebb 1,6 másodpercben keres élesebb, kevésbé bemozdult képet. Az elemzés a böngészőben fut. A kiválasztott képen az arcra kattintva a keresést arra a területre irányíthatod, és mindkét változatot nagyítva is összehasonlíthatod. A két kép közül bármelyikkel folytathatod.

A **Snitt értékelése** részen csillagozhatsz, 1–5 pontot adhatsz, koronával jelölheted a végső válogatásba szánt klipet, és megjegyzést írhatsz hozzá. Az **Értékelés mentése** rögzíti a változtatásokat. Az összefűzésnél a **Koronás snittek hozzáadása** időrendben tölti fel a szabad helyeket. A sorrend kézzel módosítható. A megjegyzések az összefűzési listában és a vágás pontosításánál is látszanak.

A Legutóbbi próbák lejátszójában a **Lomtárba** gomb a megjelenített MP4-et a Windows Lomtárába küldi. A megerősítés jelzi a koronát és az összefűzési listában szereplést. Siker után a klip az előzményekből és a nyitott összefűzési listáról is eltűnik. A leállított és hibás, fájl nélküli próbákhoz külön **Eltávolítás az előzményekből** gomb tartozik.

A Legutóbbi próbákban modellcímke mutatja, hogy LTX vagy H3 készült-e. A H3 címkéjén a mentett modell neve is szerepel, ha a recept tartalmazza. Az új fájlnevekben a Hub_H3 vagy Hub_LTX előtag jelenik meg, H3-nál a konkrét modellnévvel együtt. A régebbi MP4-ek fájlneve a helyén marad.
