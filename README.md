# RUsh — RSG : Restau, Study & Go!

Plateforme étudiante : affluence des restos U en temps réel (signalée par les étudiants), menus du jour, « Plans B » avec réductions chez les partenaires, avis et points.

| Dossier | Contenu |
|---|---|
| `front/` | Application Angular 22 : les écrans de la maquette (En direct, fiche établissement, Plans B, Profil, connexion) |
| `back/` | API NestJS 12 (voir `back/README.md`) |
| `supabase/` | Migrations SQL (schéma, fonctions, RLS, storage), données de démo `seed.sql`, et `demo-refresh.sql` |
| `docs/API_CONTRACT.md` | Contrat d'API entre front, back et BDD |

---

## ▶️ Lancer le projet (Mac)

> ⚠️ Ne mets **pas** le projet sur le Bureau ni dans Documents s'ils sont synchronisés avec iCloud : ça casse `node_modules`.
> Utilise un dossier normal, par exemple `~/dev`.

**1. Une seule fois : la base Supabase.** Si ce n'est pas déjà fait par l'équipe, dans Supabase > SQL Editor, exécute dans l'ordre
les 4 fichiers de `supabase/migrations/`, puis `supabase/seed.sql`.

**2. Une seule fois : les clés du back.** Copie ton ancien fichier `back/.env` (celui qui marche déjà) dans le dossier `back/` de cette version.
(Sinon : `cp back/.env.example back/.env` puis remplis `SUPABASE_URL` et `SUPABASE_SERVICE_ROLE_KEY`.)
Ce fichier contient une clé secrète : il ne doit jamais être envoyé sur GitHub ni dans le front.

**3. À chaque fois : lancer.** Ouvre le Terminal et tape :

```bash
cd ~/dev/projet-RUsh-Raouf-Steve-Georges
bash start.sh
```

La première fois, ça installe tout (1 à 2 minutes). Ensuite le site s'ouvre tout seul sur **http://localhost:4200**.
Swagger (doc de l'API) : http://localhost:3000/api/docs. Pour tout arrêter : **Ctrl + C** dans le Terminal.

### Préparer une démo

- Crée un compte sur la page **Inscription**. Avec un email `@etu.sorbonne-universite.fr` (domaine de démo), le statut étudiant est vérifié automatiquement.
  Sinon, envoie un justificatif depuis **Profil**, puis valide-le (admin) ou passe `student_status` à `verified` dans la table `profiles`.
- Juste avant de présenter, exécute `supabase/demo-refresh.sql` dans le SQL Editor : il remet les menus du jour et l'affluence de la maquette (Censier blindé, Mabillon tranquille…).
- Signaler l'affluence exige d'être à moins de 500 m du lieu. Pour tester depuis chez toi, mets `CROWD_REQUIRE_LOCATION=false` dans `back/.env` (à remettre à `true` en production).
- Pour tester les codes Premium : dans la table `profiles`, mets une date future dans `premium_until`.

### En cas de souci

| Message | Solution |
|---|---|
| « Impossible de joindre l'API RUsh » | Le back n'est pas lancé, ou `back/.env` est faux. Regarde les erreurs dans le Terminal. |
| « Aucun campus en base » | Exécute `supabase/seed.sql`. |
| `EADDRINUSE :3000` ou `:4200` | Un ancien serveur tourne encore : ferme les autres fenêtres de Terminal, ou redémarre le Mac. |
| Erreurs bizarres après une mise à jour | Supprime `front/node_modules` et `back/node_modules`, puis relance `bash start.sh`. |

---

## Côté code (front)

```
front/src/app/
  core/api/        RushApiService (appels typés), types du contrat, interceptor Bearer, messages d'erreur
  core/auth/       AuthService (Supabase Auth), guards
  core/state/      SessionStore (profil + points), Realtime (affluence en direct), codes révélés, tiroir
  core/geo/        LocationService : GPS si on est près d'un campus, sinon le campus du profil
  core/ui/         niveaux d'affluence, horloge, toasts
  layout/          header, fiche établissement (tiroir)
  pages/           live (En direct), plan-b, profil, auth (connexion / inscription)
  shared/          icônes, pastille d'affluence, ligne de lieu, mini-carte, carte bon plan
```

- Toutes les données passent par l'API NestJS. Le front n'utilise Supabase en direct que pour la connexion et le temps réel (clé *publishable*, publique par nature).
- Styles : `front/src/styles.scss`, repris de la maquette (couleurs, police Archivo, mode sombre).
- Le rendu se fait côté navigateur (`app.routes.server.ts` en `RenderMode.Client`), car les pages dépendent du GPS et de la session.
