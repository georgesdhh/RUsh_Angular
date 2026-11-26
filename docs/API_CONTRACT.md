# RUsh — Contrat d'API v1

Base URL : `http://localhost:3000/api` (dev). Documentation interactive : `GET /api/docs` (Swagger), schéma OpenAPI : `GET /api/docs-json`.

## Conventions

- **Auth** : le front se connecte avec Supabase Auth (`supabase.auth.signUp / signInWithPassword`), puis envoie
  `Authorization: Bearer <session.access_token>` à chaque appel. Sans token, seules les routes marquées 🌐 répondent.
- **JSON en camelCase**, dates en ISO 8601 (UTC), identifiants en UUID.
- **Pagination** : `?page=1&limit=20` (max 50) → `{ "data": [...], "meta": { "page", "limit", "total", "totalPages" } }`.
- **Erreurs** (toujours ce format) :

```json
{ "statusCode": 429, "error": "RATE_LIMITED", "message": "Doucement ! Réessaie dans quelques minutes.",
  "details": { "retry_after_minutes": 10 }, "path": "/api/places/…/crowd/reports", "timestamp": "2026-11-25T11:20:00.000Z" }
```

Le front doit se baser sur `error` (code stable) ; `message` est un texte français affichable.

| HTTP | `error` | Quand |
|---|---|---|
| 400 | `VALIDATION_ERROR` (`details: [{ field, errors[] }]`), `INVALID_INPUT`, `INVALID_FILE`, `LOCATION_REQUIRED` | Entrée invalide |
| 401 | `AUTH_REQUIRED`, `INVALID_TOKEN` | Pas connecté / token expiré → rafraîchir la session |
| 403 | `FORBIDDEN`, `STUDENT_NOT_VERIFIED`, `PREMIUM_REQUIRED` | Droits insuffisants |
| 404 | `NOT_FOUND`, `PLACE_NOT_FOUND`, `OFFER_NOT_FOUND`, `PROFILE_NOT_FOUND` | |
| 409 | `CONFLICT`, `ALREADY_REVIEWED`, `ALREADY_VERIFIED`, `VERIFICATION_PENDING`, `OFFER_INACTIVE`, `OFFER_SOLD_OUT` | |
| 422 | `TOO_FAR` (`details: { distance_m, max_distance_m }`) | Signalement trop loin du lieu |
| 429 | `RATE_LIMITED` | Anti-spam |

**Rôles** : `student` (défaut), `partner` (gère ses établissements et offres), `admin`.
**Statut étudiant** : `unverified` → `pending` → `verified` / `rejected`. Vérifié automatiquement à l'inscription si le domaine de l'email est connu (`university_email_domains`).

**Niveaux d'affluence** (identiques à la maquette) : `green` < 40 % ≤ `orange` < 75 % ≤ `red`. Labels : Tranquille / Ça se remplit / Blindé.

---

## 1. Compte & vérification étudiante

| Méthode | Route | Accès | Description |
|---|---|---|---|
| GET | `/me` | connecté | Profil |
| PATCH | `/me` | connecté | `{ username?, displayName?, campusId?, diets? }` |
| GET | `/me/student-verification` | connecté | Statut + dernière demande |
| POST | `/me/student-verification` | connecté | multipart, champ `document` (JPEG/PNG/PDF, 5 Mo) |
| GET | `/admin/student-verifications?status=pending` | admin | Liste avec `documentUrl` signée (10 min) |
| PATCH | `/admin/student-verifications/:id` | admin | `{ status: "approved" \| "rejected", note? }` |
| GET | `/campuses?q=` | 🌐 | Liste des campus (écran d'inscription) |

`GET /me` → 200

```json
{
  "id": "6f1c…", "email": "julie@etu.sorbonne-universite.fr", "username": "julie_b", "displayName": "Julie",
  "campusId": "20000000-0000-4000-8000-000000000001", "role": "student", "studentStatus": "verified",
  "isPremium": false, "premiumUntil": null, "diets": ["vege"], "points": 120,
  "level": { "key": "scout", "name": "Éclaireur", "min": 100, "nextAt": 200, "progress": 20 },
  "createdAt": "2026-11-25T10:00:00.000Z"
}
```

## 2. Recherche & filtres — 🌐 `GET /places`

| Paramètre | Exemple | Notes |
|---|---|---|
| `q` | `tacos` | nom, adresse, description |
| `kind` | `ru,cafet` | `ru`, `cafet`, `restaurant`, `fast_food`, `coffee_shop`, `bakery` |
| `campusId` | uuid | |
| `priceMax` | `2` | 1 à 3 |
| `diet` | `vege` | `vege`, `vegan`, `sansporc`, `halal`, `sans_gluten` |
| `hasOffer` | `true` | uniquement les lieux avec bon plan actif |
| `openNow` | `true` | selon les horaires (heure de Paris) |
| `lat`, `lng`, `radiusKm` | `48.846`, `2.355`, `1` | `radiusKm` et `sort=distance` exigent lat/lng |
| `sort` | `relevance` \| `distance` \| `crowd` \| `rating` | |
| `page`, `limit` | | |

Réponse 200 (un élément) :

```json
{
  "id": "30000000-0000-4000-8000-000000000001", "campusId": "…", "kind": "ru", "name": "RU Censier",
  "address": "31 rue Geoffroy-Saint-Hilaire, 75005", "city": "Paris", "location": { "lat": 48.8406, "lng": 2.3537 },
  "priceLevel": 1, "diets": ["vege"], "isPartner": false, "coverPhotoUrl": null,
  "distanceM": 320, "walkMinutes": 4,
  "crowd": { "occupancy": 92, "level": "red", "label": "Blindé", "waitMinutes": 20, "updatedAt": "2026-11-25T11:22:00Z" },
  "rating": { "average": 4.1, "count": 37 }, "activeOffers": 0, "bestDiscount": null, "isOpen": true
}
```

`crowd.occupancy` vaut `null` s'il n'y a pas eu de signalement depuis 45 min.

**Ajouts v1.1 (pour les listes du front)** : chaque élément de `GET /places` et de `GET /places/suggestions` contient aussi
`todayMenu` (`{ date, starter, main, dessert }` ou `null`), et `crowd.lastReporter` / `crowd.reportCount` quand il y a des signalements.

## 3. Suggestions géolocalisées — 🌐 `GET /places/suggestions?lat=&lng=&diet=`

Sans `lat/lng`, utilise `campusId` (ou le campus du profil). Réponse :

```json
{
  "origin": { "lat": 48.846, "lng": 2.355 },
  "best":    { "…PlaceSummary": "RU le moins chargé, distance prise en compte" },
  "nearest": { "…PlaceSummary": "RU/cafèt' le plus proche" },
  "canteens": [ "…PlaceSummary (RU + cafèts à moins de 2 km, du plus proche au plus loin)" ],
  "planB": { "recommended": true, "reason": "nearest_is_full", "partners": [ "…PlaceSummary avec bon plan, < 600 m" ] }
}
```

`reason` : `ok`, `nearest_is_full`, `all_full`, `no_canteen_nearby`.

## 4. Communauté : affluence & avis

| Méthode | Route | Accès |
|---|---|---|
| GET | `/places/:id/crowd?weekday=` | 🌐 |
| POST | `/places/:id/crowd/reports` | étudiant vérifié |
| GET | `/places/:id/reviews?sort=recent\|rating_desc\|rating_asc&page=` | 🌐 |
| POST | `/places/:id/reviews` | étudiant vérifié |
| PATCH | `/reviews/:id` | auteur |
| DELETE | `/reviews/:id` | auteur ou admin → 204 |

`POST /places/:id/crowd/reports`

```json
{ "level": "red", "waitMinutes": 20, "lat": 48.8407, "lng": 2.3538 }
```

→ 201 `{ "reportId": "…", "pointsAwarded": 5, "crowd": { "occupancy": 90, "level": "red", "label": "Blindé", "waitMinutes": 20, "updatedAt": "…", "reportCount": 1, "lastReporter": "Julie" } }`

Règles : 1 signalement par lieu toutes les 10 min, 12 par heure max, position à moins de 500 m (configurable). Erreurs : `RATE_LIMITED`, `TOO_FAR`, `LOCATION_REQUIRED`, `STUDENT_NOT_VERIFIED`.

`GET /places/:id/crowd` → `{ placeId, current: CrowdSnapshot, curve: [{ "slot": "12:00", "occupancy": 80, "samples": 14 }], bestSlot: { "slot": "13:30", … } | null }`

**Temps réel** : le front peut écouter la table `place_crowd_status` avec Supabase Realtime (lecture publique), puis rafraîchir l'affichage :

```ts
supabase.channel('crowd').on('postgres_changes',
  { event: '*', schema: 'public', table: 'place_crowd_status' }, (p) => refresh(p.new.place_id)).subscribe();
```

`POST /places/:id/reviews` `{ "rating": 4, "comment": "Bon bourguignon" }` → 201 `{ review: { id, placeId, rating, comment, author: { name, username }, isMine, createdAt, updatedAt }, pointsAwarded: 10 }`

## 5. Offres (bons plans)

| Méthode | Route | Accès |
|---|---|---|
| GET | `/offers?placeId=&campusId=&diet=&premiumOnly=&lat=&lng=&page=` | 🌐 |
| GET | `/offers/:id` | 🌐 |
| POST | `/offers/:id/redeem` | connecté (étudiant vérifié, Premium si requis) |
| GET | `/me/redemptions` | connecté |
| GET | `/offers/manage?placeId=&status=` | partner, admin |
| POST | `/offers` | partner (sur ses lieux), admin |
| PATCH | `/offers/:id` | partner (sur ses lieux), admin |
| DELETE | `/offers/:id` | partner, admin → 204 (archivage) |

Une offre publique ne contient **jamais** le code :

```json
{ "id": "…", "placeId": "…", "title": "Tacos Falafel ou Poulet", "description": "…", "discountLabel": "-30%",
  "diets": ["vege"], "premiumOnly": true, "startsAt": "…", "endsAt": null, "codeValidityMinutes": 90,
  "locked": true, "place": { "id": "…", "name": "O'Tacos Censier", "kind": "fast_food", "address": "…", "location": {…}, "coverPhotoUrl": null },
  "distanceM": 210, "walkMinutes": 3 }
```

`POST /offers/:id/redeem` → 200 `{ "redemptionId": "…", "code": "RUSH24", "revealedAt": "…", "expiresAt": "…", "alreadyRedeemed": false, "pointsAwarded": 2 }`
(1 utilisation par offre et par jour ; un 2e appel le même jour renvoie le même code avec `alreadyRedeemed: true`.)

`POST /offers` :

```json
{ "placeId": "…", "title": "Bagel Avocado-Crudités", "discountLabel": "-20%", "code": "VEGGIE10",
  "diets": ["vege", "sansporc"], "premiumOnly": true, "endsAt": "2027-01-31T23:00:00Z", "maxRedemptions": 500,
  "codeValidityMinutes": 120, "status": "active" }
```

## 6. Points

| Méthode | Route | Accès |
|---|---|---|
| GET | `/me/points?page=` | connecté |
| GET | `/me/stats` | connecté |
| GET | `/leaderboard?campusId=&period=week\|month\|all&limit=` | 🌐 |
| POST | `/admin/users/:id/points` `{ delta }` | admin |

Barème : +5 signalement, +10 premier avis sur un lieu, +2 première utilisation d'une offre. Plafond : 100 pts gagnés par jour.

`GET /me/points` → `{ balance: 120, level: {…}, history: { data: [{ id, delta: 5, reason: "crowd_report", label: "Signalement d’affluence", refId, createdAt }], meta } }`

`GET /me/stats` → `{ crowdReports: 47, reviews: 3, activeDays: 12, campusRank: 3, campusId: "…" }` (écran Profil ; `campusRank` = rang au total des points sur le campus du profil, ou au général sans campus)

`GET /leaderboard` → `{ period: "week", campusId: null, entries: [{ rank: 1, userId, name: "Karim B.", points: 310, isMe: false }] }`

## 7. Fiches établissements

| Méthode | Route | Accès |
|---|---|---|
| GET | `/places/:id` | 🌐 |
| POST | `/places` | admin |
| PATCH | `/places/:id` | admin, partner propriétaire (`isPartner`, `ownerId`, `isActive` : admin seulement) |
| DELETE | `/places/:id` | admin → 204 (désactivation) |
| PUT | `/places/:id/opening-hours` | admin, partner propriétaire |
| PUT | `/places/:id/menus/:date` (YYYY-MM-DD) | admin, partner propriétaire |
| POST | `/places/:id/photos` (multipart `photo`, `caption?`, `cover?`) | admin, partner propriétaire |
| DELETE | `/places/:id/photos/:photoId` | admin, partner propriétaire → 204 |

`GET /places/:id` → résumé + :

```json
{
  "description": "…", "contact": { "phone": "+33 1 …", "website": "https://…" },
  "openingHours": [{ "weekday": 1, "opensAt": "11:30", "closesAt": "14:00" }],
  "photos": [{ "id": "…", "url": "https://…/place-photos/…", "caption": null, "position": 0 }],
  "todayMenu": { "date": "2026-11-25", "starter": "Salade de lentilles corail", "main": "Bœuf bourguignon, purée", "dessert": "Tarte fine aux pommes" },
  "crowd": { "occupancy": 92, "level": "red", "label": "Blindé", "waitMinutes": 20, "updatedAt": "…", "reportCount": 6, "lastReporter": "Julie" },
  "rating": { "average": 4.1, "count": 37, "distribution": { "1": 1, "2": 2, "3": 5, "4": 14, "5": 15 } },
  "offers": [ "…offres publiques" ], "isOpen": true, "updatedAt": "…"
}
```

`PUT /places/:id/opening-hours` `{ "slots": [{ "weekday": 1, "opensAt": "11:30", "closesAt": "14:00" }] }` (weekday 1 = lundi ; `closesAt` < `opensAt` = fermeture après minuit).

## Administration

| Méthode | Route | Description |
|---|---|---|
| GET | `/admin/users?q=&role=&studentStatus=` | Liste des profils |
| PATCH | `/admin/users/:id` | `{ role?, studentStatus?, premiumUntil? }` (Premium manuel en attendant le paiement) |
