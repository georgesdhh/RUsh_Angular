# RUsh — RSG : Restau, Study & Go!

> **Où manger maintenant ?** L'affluence des restos U et des cafèts en temps réel, signalée par les étudiants sur place,
> les menus du CROUS, et des « Plans B » avec réductions étudiantes quand le RU est blindé.

Projet étudiant : **Raouf, Steve, Georges**.

| Dossier | Contenu |
|---|---|
| `front/` | Application web **Angular 22** (s'utilise aussi comme une app sur téléphone) |
| `back/` | API **NestJS 12** (voir aussi `back/README.md`) |
| `supabase/` | Base de données : migrations SQL, données de démo, scripts de démo |
| `docs/API_CONTRACT.md` | Contrat d'API d'origine (v1) entre front, back et base |
| `Dockerfile`, `render.yaml` | Hébergement (un seul service pour le site + l'API) |

---

## Sommaire

1. [Fonctionnalités prévues (cahier des charges)](#1-fonctionnalités-prévues-cahier-des-charges)
2. [Fonctionnalités ajoutées en plus](#2-fonctionnalités-ajoutées-en-plus)
3. [Architecture](#3-architecture)
4. [Installer et lancer en local](#4-installer-et-lancer-en-local)
5. [Compiler, tester, vérifier](#5-compiler-tester-vérifier)
6. [Mode démo : activer, désactiver, nettoyer](#6-mode-démo--activer-désactiver-nettoyer)
7. [Variables d'environnement](#7-variables-denvironnement)
8. [Administration](#8-administration)
9. [Données : import des menus CROUS et des Plans B](#9-données--import-des-menus-crous-et-des-plans-b)
10. [Héberger le site](#10-héberger-le-site)
11. [Organisation du code](#11-organisation-du-code)
12. [Dépannage](#12-dépannage)
13. [Limites connues et pistes](#13-limites-connues-et-pistes)

---

## 1. Fonctionnalités prévues (cahier des charges)

Le périmètre de départ est celui du contrat d'API v1 (`docs/API_CONTRACT.md`). Tout est fait :

| # | Fonctionnalité prévue | État |
|---|---|---|
| 1 | **Compte étudiant** : inscription / connexion (Supabase Auth), profil (pseudo, campus, régimes) | ✅ |
| 1 | **Vérification étudiante** : automatique si l'email est universitaire connu, sinon justificatif (photo / PDF) validé par un admin | ✅ |
| 2 | **Recherche de lieux** : par type, campus, prix, régime, bon plan, ouvert maintenant, distance | ✅ |
| 3 | **Suggestions géolocalisées** : meilleur RU (attente + marche), RU le plus proche, Plan B recommandé si le RU est blindé | ✅ |
| 4 | **Affluence signalée par les étudiants** : Tranquille / Ça se remplit / Blindé, temps d'attente, mise à jour en temps réel | ✅ |
| 4 | **Prévision d'affluence** : courbe par créneau et « meilleur créneau » | ✅ |
| 4 | **Avis** : note 1–5 + commentaire, modification / suppression | ✅ |
| 5 | **Bons plans (offres)** chez les partenaires : code promo révélé à la demande, offres réservées Premium | ✅ |
| 6 | **Points et niveaux** : +5 par signalement, +10 par avis, +2 par bon plan utilisé ; classement par campus | ✅ |
| 7 | **Fiches établissement** : horaires, photos, menu du jour, affluence, note, offres | ✅ |
| — | **Administration** : utilisateurs, rôles, justificatifs, points | ✅ |

---

## 2. Fonctionnalités ajoutées en plus

Tout ce qui suit n'était **pas** dans le cahier des charges de départ.

### 🍽️ Menus et horaires réels
- **Import automatique des menus du CROUS** (flux public de l'appli « Crous Mobile ») : au démarrage puis toutes les 6 h, d'aujourd'hui à J+14,
  menu complet par service (matin / midi / soir) et par section (entrées, plats, desserts…). Un menu saisi à la main n'est jamais écrasé.
- **Menus de la semaine** sur la fiche : onglets *Aujourd'hui / Demain / Jeu 3 / Ven 4…*.
- Mise en forme des plats (majuscules, mention 🌱 végé, coût en points CROUS).
- **Horaires intelligents** : services midi / soir, cafèts ouvertes « en continu » (8h–18h), semaine regroupée (« Lun – Ven 08:00–18:00 »),
  jours fermés affichés.
- Modes **Maintenant / ☀️ Midi / 🌙 Soir** sur l'accueil pour anticiper le repas suivant.

### 🗺️ Plans B et trajets
- **Import des Plans B depuis OpenStreetMap** : fast-foods, restaurants, boulangeries autour de chaque campus (script `npm run import:osm`).
- Filtres : type, menu / réduc' étudiante, code promo dispo, petit budget, régime.
- **Lieux fermés grisés** et placés en fin de liste (toujours consultables).
- **Temps de trajet réels** à pied et à vélo (itinéraire dans les rues via Valhalla / OpenStreetMap), lien Google Maps pour les transports.
- **Carte interactive** (MapLibre) des RU, cafèts et Plans B.
- Choix du campus ou position GPS.

### 🏆 Gamification, boutique et Premium
- **Boutique de points** : codes de réduction sur le Pass Premium (-10 %, -25 %, -50 %, offert) et codes partenaires (boisson, dessert, -15 %).
  Le solde dépensable est séparé des points gagnés : dépenser ne fait pas baisser le niveau ni le classement.
- **Page « Gagner des points »** qui explique le barème.
- **Pass Premium** (0,49 €/mois ou 1,99 €/an) avec codes promo — **paiement fictif** (projet étudiant, aucune carte débitée).
  Avantages : codes promo réservés Premium chez les partenaires ✅ · alertes « ton RU se vide » 🚧 **à terminer** (voir [§ 13](#13-limites-connues-et-pistes)).
- **Notifications** dans l'appli (cloche) : statut étudiant validé, Premium activé, code acheté, grève sur un favori…

### 🛡️ Anti-triche des points
- Il faut être **à moins de 200 m** du lieu pour signaler (position GPS vérifiée par le serveur).
- **Déplacements impossibles** détectés (deux lieux trop éloignés en trop peu de temps) → pas de points.
- 1 signalement payé par lieu et par service, 5 payés par jour, plafond de 30 pts/jour.
- Points des signalements **en attente 24 h** avant d'être dépensables (un admin peut les annuler).
- Le signalement est toujours enregistré (il sert l'affluence) même quand il ne rapporte rien.

### 🚨 Signaler une erreur
- Sur chaque fiche : *Menu faux, Horaires faux, Fermé exceptionnellement, Grève, Autre*.
- **Bandeau d'alerte** sur la fiche en cas de grève / fermeture (orange « à vérifier », rouge « confirmée par RUsh »).
- Anti-spam : 10 signalements par jour, pas de doublon sur 6 h, aucun point gagné.
- Onglet admin **« Erreurs signalées »** (à traiter / confirmés / corrigés / rejetés, note interne).

### ⭐ Favoris
- Étoile sur chaque lieu (fiche et liste). Sans compte : gardés dans le navigateur ; connecté : enregistrés sur le compte.
- **Notification automatique** aux étudiants qui suivent un lieu quand un admin y confirme une grève ou une fermeture.

### 🏠 Accueil
- **Top 3** : le meilleur choix maintenant (attente + marche) et deux alternatives.
- Encart « Ton RU le plus proche est blindé → Plans B ».
- Rafraîchissement automatique (temps réel + toutes les minutes).

### 📱 Mobile et installation
- Interface **adaptée au téléphone** : barre de navigation en bas, fiche en plein écran, filtres qui défilent, zones tactiles larges.
- **Installable sur l'écran d'accueil** (manifest web, icônes) : s'ouvre comme une app, sans barre du navigateur.
- Logo optimisé, encoches des iPhone prises en compte.

### 🧪 Mode démo
- **Simulation d'affluence** réaliste pour les présentations (voir [§ 6](#6-mode-démo--activer-désactiver-nettoyer)),
  clairement signalée (bandeau « Mode démo », badge « donnée simulée »).
- Scripts SQL pour préparer (`demo-refresh.sql`) et nettoyer (`demo-cleanup.sql`) la démo.

### ⚙️ Technique
- **Un seul service à héberger** : le back sert aussi le site (Docker + Render prêts à l'emploi).
- Limitation de débit (anti-spam global), validation stricte des entrées, erreurs au format stable.
- Documentation Swagger de toute l'API : `http://localhost:3000/api/docs`.

---

## 3. Architecture

```
            Téléphone / ordinateur (navigateur)
                         │
                         ▼
   ┌──────────── Back NestJS (port 3000) ─────────────┐
   │  /api/...     → API (Swagger : /api/docs)         │
   │  /, /plans-b… → site Angular (en production)      │
   └───────────────┬──────────────────────────────────┘
                   │ clé service_role (secrète, serveur seulement)
                   ▼
   Supabase : Postgres (tables, fonctions SQL, RLS) · Auth · Storage · Realtime
                   ▲
                   │ clé publishable (publique) : connexion + temps réel uniquement
            Front Angular
```

- **Front** (`front/`) : Angular 22, signaux, rendu côté navigateur. Il passe par l'API pour toutes les données ;
  il ne parle à Supabase en direct que pour la connexion et le temps réel de l'affluence.
- **Back** (`back/`) : NestJS 12. Vérifie le jeton Supabase de chaque requête, applique les règles métier.
  Les règles sensibles (points, anti-triche, codes promo, achats) sont dans des **fonctions SQL atomiques**.
- **Base** (`supabase/`) : Postgres avec RLS (aucune écriture directe possible depuis le front).
- **Services externes gratuits, sans clé** : flux CROUS (menus), OpenStreetMap / Overpass (Plans B), Valhalla (trajets), tuiles de carte.

---

## 4. Installer et lancer en local

### Prérequis
- **Node.js 24** (LTS) — https://nodejs.org (minimum 22).
- Un projet **Supabase** (gratuit) — https://supabase.com.
- Mac / Linux / Windows. ⚠️ Pas de dossier synchronisé iCloud / OneDrive (ça casse `node_modules`) : utilise par exemple `~/dev`.

### Étape 1 — La base Supabase (une seule fois)

Dans **Supabase → SQL Editor → New query**, colle puis exécute (**Run**) chaque fichier, **dans cet ordre** :

| # | Fichier | Contenu |
|---|---|---|
| 1 | `supabase/migrations/init_schema.sql` | Tables |
| 2 | `supabase/migrations/functions.sql` | Fonctions SQL (affluence, points, recherche…) |
| 3 | `supabase/migrations/rls.sql` | Sécurité (RLS) |
| 4 | `supabase/migrations/storage.sql` | Stockage (photos, justificatifs) |
| 5 | `supabase/seed.sql` | Données de démo (campus, RU, partenaires) |
| 6 | `supabase/migrations/rewards_billing_notifications.sql` | Boutique, Premium, notifications |
| 7 | `supabase/migrations/osm_import.sql` | Import OpenStreetMap |
| 8 | `supabase/migrations/anti_cheat_points.sql` | Anti-triche des points |
| 9 | `supabase/migrations/crous_menus.sql` | Menus CROUS |
| 10 | `supabase/migrations/place_issue_reports.sql` | Signaler une erreur |
| 11 | `supabase/migrations/place_favorites.sql` | Favoris |

⚠️ Le dossier `migrations/` range les fichiers par ordre alphabétique : suis **l'ordre de ce tableau**, pas celui du dossier.
Les migrations à partir de la n° 6 peuvent être relancées sans risque (idempotentes).

Puis dans **Authentication → Providers → Email**, garde **Confirm email** activé.

### Étape 2 — Les clés du back (une seule fois)

```bash
cp back/.env.example back/.env
```

Ouvre `back/.env` et remplis (Supabase → **Project Settings → API**) :
- `SUPABASE_URL` : l'URL du projet ;
- `SUPABASE_SERVICE_ROLE_KEY` : la clé **secrète** (`service_role` ou `sb_secret_…`).

> 🔒 Ce fichier ne doit **jamais** être envoyé sur GitHub ni dans le front (il est déjà dans `.gitignore`).

Le front utilise la clé **publishable** (publique par nature), déjà dans `front/src/environments/`.

### Étape 3 — Lancer

**En une commande (Mac / Linux)** :

```bash
cd ~/dev/projet-RUsh-Raouf-Steve-Georges
bash start.sh
```

La première fois, ça installe tout (1–2 min). Le site s'ouvre sur **http://localhost:4200**. **Ctrl + C** pour tout arrêter.

**À la main (deux terminaux, ou sous Windows)** :

```bash
# Terminal 1 — API
cd back
npm install          # la première fois
npm run start:dev    # http://localhost:3000/api  (Swagger : /api/docs)

# Terminal 2 — site
cd front
npm install          # la première fois
npm start            # http://localhost:4200
```

Les deux se rechargent tout seuls quand on modifie un fichier.

### Étape 4 — Premier compte et premier admin

1. Crée un compte sur **/inscription**. Avec un email `@etu.sorbonne-universite.fr` (domaine de démo), le statut étudiant est vérifié automatiquement.
2. Pour en faire un admin, dans le SQL Editor :
   ```sql
   update public.profiles set role = 'admin'
   where id = (select id from auth.users where email = 'ton.email@exemple.fr');
   ```
3. Reconnecte-toi : l'onglet **Admin** apparaît.

### Tester depuis un téléphone (même Wi-Fi)

```bash
cd front && npx ng serve --host 0.0.0.0
```

Puis sur le téléphone : `http://<IP-de-ton-ordi>:4200`. Ajoute aussi cette adresse dans `FRONT_URL` de `back/.env` (séparée par une virgule).
Le GPS du téléphone ne fonctionne qu'en HTTPS : en local, choisis un campus à la main.

---

## 5. Compiler, tester, vérifier

| Commande | Dossier | Rôle |
|---|---|---|
| `npm run build` | `back/` | Compile l'API dans `back/dist/` |
| `npm run start:prod` | `back/` | Lance l'API compilée |
| `npm test` | `back/` | Tests unitaires (25 tests : points, horaires, menus CROUS, signalements, favoris…) |
| `npm run test:e2e` | `back/` | Tests HTTP (Supabase simulé) |
| `npm run lint` | `back/` | Analyse du code (oxlint) |
| `npx tsc --noEmit -p tsconfig.json` | `back/` | Vérification des types |
| `npx ng build` | `front/` | Compile le site dans `front/dist/rush-frontend/browser/` |

**Tester le mode production en local** (site + API sur le même port, comme en ligne) :

```bash
cd front && npx ng build
cd ../back && npm run build
FRONT_DIST=../front/dist/rush-frontend/browser node dist/main
# → http://localhost:3000 (site) et http://localhost:3000/api (API)
```

> ⚠️ Ne lance pas `npm run build` du back pendant que `npm run start:dev` tourne : ils utilisent le même dossier `dist/`.
> Si le serveur de dev affiche `Cannot find module './app.module'`, arrête-le, supprime `back/tsconfig.build.tsbuildinfo` et relance.

---

## 6. Mode démo : activer, désactiver, nettoyer

### Ce que fait la simulation

Activée avec `CROWD_SIMULATION=true` dans `back/.env` :

1. **Un compte technique « Simulation RUsh »** est créé (personne ne peut s'y connecter). Il ne gagne pas de points et n'apparaît pas au classement.
2. **Toutes les 5 minutes**, il envoie une affluence fictive pour chaque RU / cafèt' **ouvert à ce moment-là** (selon ses vrais horaires),
   en suivant une courbe réaliste :
   - RU : grand pic vers 12h25, petit pic vers 19h ;
   - cafèts : pics vers 10h, 12h30 et 16h ;
   - chaque lieu a son « caractère » (certains toujours pleins, d'autres calmes) + un peu de hasard ;
   - l'attente est déduite de l'affluence (jusqu'à ~28 min quand c'est blindé).
3. **Au premier démarrage**, 7 jours d'historique fictif sont générés (toutes les 30 min, heures d'ouverture) :
   c'est ce qui remplit les graphiques d'affluence et le « Meilleur créneau ».
4. **C'est affiché clairement** : bandeau jaune « Mode démo » en haut du site, badge « donnée simulée » sur les lignes,
   « (donnée simulée pour la démo) » sur la fiche. Les menus et horaires, eux, restent réels.

### Activer

```bash
# back/.env
CROWD_SIMULATION=true
```

Puis relance le back. Dans les logs : `Simulation d'affluence ACTIVE sur 154 RU/cafèts`.

### Désactiver

```bash
# back/.env
CROWD_SIMULATION=false
```

Puis relance le back. Plus aucun signalement fictif ; l'affluence « en direct » simulée disparaît d'elle-même en ~30 min,
et le bandeau « Mode démo » disparaît.

### Nettoyer avant d'ouvrir aux vrais étudiants

Les faux signalements **restent dans la base** après la désactivation, et les graphiques / « meilleur créneau » continueraient
à s'en servir. **Une fois**, après avoir désactivé la simulation :

> Supabase → SQL Editor → coller **`supabase/demo-cleanup.sql`** → Run.

Ça supprime uniquement les données du compte « Simulation RUsh » (les vrais signalements sont conservés).
⚠️ Si tu relances ensuite la simulation, les 7 jours d'historique fictif sont recréés.

### Autres réglages utiles pour une démo

| Besoin | Réglage |
|---|---|
| Signaler l'affluence depuis chez soi | `CROWD_REQUIRE_LOCATION=false` dans `back/.env` (les **admins** n'ont de toute façon pas besoin d'être sur place). À remettre à `true` en vrai. |
| Retrouver l'état « maquette » (Censier blindé, Mabillon tranquille…) | Juste avant la présentation : `supabase/demo-refresh.sql` dans le SQL Editor (n'efface rien). |
| Étudiant vérifié tout de suite | S'inscrire avec un email `@etu.sorbonne-universite.fr`, ou `STUDENT_AUTO_VERIFY_SECONDS=60` (justificatif validé automatiquement au bout de 60 s ; `0` = validation manuelle par un admin). |
| Points dépensables tout de suite | `POINTS_PENDING_HOURS=0` |
| Tester le paiement Premium (fictif) | Carte `4242 4242 4242 4242` → acceptée ; `4000 0000 0000 0002` → refusée. Date future quelconque, CVC quelconque. |
| Donner le Premium à la main | `update public.profiles set premium_until = now() + interval '30 days' where id = '<uuid>';` |
| Forcer l'import des menus CROUS | Admin → bouton d'import, ou `POST /api/admin/menus/import-crous` |

### Check-list « mise en ligne pour les étudiants »

- [ ] `CROWD_SIMULATION=false` (déjà le cas dans `render.yaml`)
- [ ] `supabase/demo-cleanup.sql` exécuté
- [ ] `CROWD_REQUIRE_LOCATION=true`
- [ ] `STUDENT_AUTO_VERIFY_SECONDS=0` si tu veux valider les justificatifs à la main
- [ ] Toutes les migrations passées (tableau du [§ 4](#étape-1--la-base-supabase-une-seule-fois))
- [ ] Adresse du site dans Supabase → Authentication → URL Configuration

---

## 7. Variables d'environnement

Fichier `back/.env` (modèle : `back/.env.example`). Le back refuse de démarrer si une valeur est invalide.

| Variable | Défaut | Rôle |
|---|---|---|
| `SUPABASE_URL` | — (obligatoire) | URL du projet Supabase |
| `SUPABASE_SERVICE_ROLE_KEY` | — (obligatoire) | Clé secrète Supabase (serveur uniquement) |
| `NODE_ENV` | `development` | `production` en ligne |
| `PORT` | `3000` | Port de l'API |
| `FRONT_URL` | `http://localhost:4200` | Origines autorisées (CORS), séparées par des virgules |
| `FRONT_DIST` | — | Dossier du site compilé : si renseigné, le back sert aussi le site (production) |
| `TRUST_PROXY` | `false` | `true` derrière un hébergeur (Render…) pour la vraie IP |
| `RATE_LIMIT_PER_MINUTE` | `120` | Requêtes max par minute et par IP |
| `CROWD_SIMULATION` | `false` | **Mode démo** : affluence fictive |
| `CROWD_REQUIRE_LOCATION` | `true` | Position exigée pour signaler |
| `CROWD_MAX_DISTANCE_M` | `200` | Distance max au lieu pour signaler |
| `CROWD_COOLDOWN_MINUTES` | `10` | Délai entre deux signalements au même endroit |
| `CROWD_REWARDED_PER_DAY` | `5` | Signalements qui rapportent des points par jour |
| `CROWD_MAX_SPEED_KMH` | `40` | Vitesse max crédible entre deux signalements |
| `POINTS_PENDING_HOURS` | `24` | Délai avant que les points d'un signalement soient dépensables |
| `POINTS_CROWD_REPORT` / `POINTS_REVIEW` / `POINTS_OFFER_REDEEMED` | `5` / `10` / `2` | Barème des points |
| `STUDENT_AUTO_VERIFY_SECONDS` | `60` | Validation auto des justificatifs (`0` = manuelle) |
| `CROUS_MENUS_IMPORT` | `true` | Import automatique des menus CROUS |
| `CROUS_FEEDS` | `paris,versailles,creteil` | CROUS régionaux importés |
| `OBSERVE_APP_KEY` / `OBSERVE_APP_SECRET` | — | Optionnel : supervision @nestjs/observe |

Front : `front/src/environments/environment*.ts` (URL de l'API, URL et clé **publishable** Supabase).
En production, l'API est appelée sur `/api` (même adresse que le site).

---

## 8. Administration

Onglet **Admin** (rôle `admin`) :

- **Justificatifs** : valider / refuser les justificatifs étudiants.
- **Erreurs signalées** : traiter les signalements (confirmer une grève → bandeau rouge + notification des abonnés ; corrigé ; rejeté ; ré-ouvrir).
- **Utilisateurs** : rôle (`student`, `partner`, `admin`), statut étudiant, Premium, ajustement de points, annulation des points en attente.
- **Import des menus CROUS** à la demande.

Rôle `partner` : gère les fiches dont il est propriétaire (horaires, menus, photos) et leurs offres (via l'API, voir Swagger).

---

## 9. Données : import des menus CROUS et des Plans B

**Menus CROUS** — automatique si `CROUS_MENUS_IMPORT=true` : au démarrage, puis au plus une fois toutes les 6 h.
Les RU sont reliés au flux par `places.crous_id`. Si le flux est indisponible, les menus déjà importés sont conservés.

**Plans B (OpenStreetMap)** — à lancer à la main depuis `back/` :

```bash
npm run import:osm                      # tous les campus, rayon 1000 m
npm run import:osm -- --radius 600      # rayon personnalisé (m)
npm run import:osm -- --campus <uuid>   # un seul campus
npm run import:osm -- --dry-run         # n'écrit rien, affiche ce qui serait importé
npm run import:osm -- --refresh         # met à jour les campus déjà importés
```

Relançable sans doublons. Données © contributeurs OpenStreetMap (licence ODbL, attribution obligatoire).

---

## 10. Héberger le site

Le back NestJS sert **aussi** le site : un seul service, un seul lien (`https://…/`), l'API sur `/api`.
Le `Dockerfile` à la racine construit le front, le back, et produit une image légère.

### Avec Render (gratuit, le plus simple)

1. Pousse le projet sur GitHub (`back/.env` n'est jamais envoyé, c'est normal).
2. Sur [render.com](https://render.com) : **New → Blueprint**, choisis le dépôt. Render lit `render.yaml`.
3. Renseigne les secrets demandés : `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (les mêmes que dans `back/.env`),
   et `FRONT_URL` = l'adresse donnée par Render (ex. `https://rush.onrender.com`).
4. Supabase → **Authentication → URL Configuration** : mets cette adresse dans **Site URL** et **Redirect URLs**
   (sinon les emails de connexion renvoient vers `localhost`).
5. Partage le lien. Sur téléphone : **Partager → Sur l'écran d'accueil** (iPhone) ou **Installer l'application** (Android).

> Offre gratuite Render : le service s'endort après 15 min sans visite ; le premier chargement prend alors ~30 s.
> Avant une démo, ouvre le lien une minute avant.

### Ailleurs (Railway, Fly.io, un VPS…)

N'importe quel hébergeur Docker convient, avec les mêmes variables d'environnement :

```bash
docker build -t rush .
docker run -p 3000:3000 --env-file back/.env -e NODE_ENV=production rush
```

Vérification : `https://<ton-site>/api/health` doit répondre `{"status":"ok",…}`.

---

## 11. Organisation du code

### Front (`front/src/app/`)

```
core/api/      RushApiService (appels typés), types du contrat, intercepteur du jeton, messages d'erreur
core/auth/     AuthService (Supabase Auth), guards (connecté, invité, admin)
core/state/    session (profil, points), temps réel, favoris, notifications, mode midi/soir, fiche ouverte
core/geo/      position (GPS ou campus), temps de trajet
core/ui/       niveaux d'affluence, horaires, menus, horloge, toasts
layout/        en-tête, fiche établissement (tiroir / plein écran sur mobile)
pages/         live (accueil), plan-b, profil, points, boutique, premium, admin, auth
shared/        icônes, pastille d'affluence, ligne de lieu, mini-carte, carte bon plan, choix du campus
```

Styles : `front/src/styles.scss` (thème sombre, police Archivo, règles mobile en bas du fichier).

### Back (`back/src/`)

```
main.ts / app.setup.ts / app.module.ts   démarrage, CORS, validation, Swagger, service du site en production
config/        validation des variables d'environnement
common/        auth (guards, décorateurs), erreurs, pagination, horaires, utilitaires
supabase/      client serveur + stockage
places/ crowd/ reviews/ offers/ points/ me/ campuses/ verification/   fonctionnalités prévues
admin/ billing/ rewards/ notifications/ issues/ favorites/ menus/ travel/   ajouts
demo/          simulation d'affluence (mode démo)
```

### Base (`supabase/`)

```
migrations/        schéma, fonctions SQL, RLS, stockage, puis un fichier par ajout (voir § 4)
seed.sql           données de démo
demo-refresh.sql   remet la démo « comme sur la maquette »
demo-cleanup.sql   supprime les données de la simulation
```

---

## 12. Dépannage

| Problème | Solution |
|---|---|
| « Impossible de joindre l'API RUsh » | Le back n'est pas lancé ou `back/.env` est faux : regarde les erreurs dans son terminal. |
| `Configuration invalide : …` au démarrage du back | Une variable de `back/.env` est absente ou mal écrite (le message dit laquelle). |
| « Aucun campus en base » | Exécute `supabase/seed.sql`. |
| Une fonctionnalité renvoie une erreur 500 (signalement d'erreur, favoris, boutique…) | La migration correspondante n'a pas été passée dans Supabase (tableau du § 4). |
| `EADDRINUSE :3000` ou `:4200` | Un ancien serveur tourne encore : ferme les autres terminaux (ou `lsof -i :3000` puis `kill <PID>`). |
| `Cannot find module './app.module'` | Arrête le back, supprime `back/tsconfig.build.tsbuildinfo`, relance. |
| « Tu dois être sur place » en testant | `CROWD_REQUIRE_LOCATION=false`, ou utilise un compte admin. |
| Les emails de connexion pointent vers `localhost` | Supabase → Authentication → URL Configuration (§ 10). |
| Erreurs bizarres après une mise à jour | Supprime `front/node_modules` et `back/node_modules`, puis relance `bash start.sh`. |
| Le site en ligne met 30 s à s'ouvrir | Offre gratuite Render qui s'endort : normal au premier accès. |

---

## 13. Limites connues et pistes

**Limites actuelles**
- **Paiement fictif** : le Pass Premium n'encaisse rien. Pour de vrais paiements, passer par Stripe Checkout.
- 🚧 **À terminer — Alertes Premium « ton RU se vide »** : l'avantage est affiché sur la page Premium,
  mais l'envoi des alertes n'est pas encore développé. Reste à faire : une tâche côté back qui surveille
  l'affluence des RU favoris des abonnés Premium et envoie une notification quand elle passe de « Blindé »
  à « Tranquille » pendant un service (avec une limite d'une alerte par service).
- **Démarrage à froid** : sans simulation, l'affluence dépend entièrement des signalements des étudiants.
- Le front n'a pas encore de tests automatisés (le back en a 25).
- Les migrations sont passées à la main dans le SQL Editor (pas de CLI Supabase branchée).

**Pistes**
- Proposer de signaler en un geste quand l'étudiant est à moins de 200 m d'un RU ouvert.
- Afficher « d'habitude à cette heure » (historique réel) quand personne n'a signalé récemment.
- Mode hors ligne (service worker) et notifications push sur le téléphone.
