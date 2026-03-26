# TP Cyber - Application Web volontairement vulnérable

## Objectif

Ce mini-projet illustre des vulnérabilités web classiques dans une application Node.js **sans framework web**.

Le projet contient:
- Base de données SQL (SQLite)
- Authentification (inscription/connexion)
- Upload de fichiers
- Téléchargement de fichiers

## Avertissement

Ce code est **volontairement vulnérable** et doit être utilisé uniquement:
- en local
- en environnement de test/TP
- hors production

## Prérequis

- Node.js 18+
- npm

## Installation

```bash
npm install
npm start
```

Puis ouvrir: `http://localhost:3000`

Compte de démonstration:
- username: `admin`
- password: `admin123`

## Vulnérabilités intégrées (volontaires)

1. Injection SQL
- Connexion: requête SQL construite par concaténation
- Recherche utilisateurs: `q` injecté directement dans une requête `LIKE`

2. Gestion des mots de passe faible
- Mots de passe stockés en clair (pas de hash)

3. Upload de fichiers non sécurisé
- Nom de fichier non assaini
- Contrôles de type/extension absents

4. Téléchargement non sécurisé
- Contrôle d'accès insuffisant (tout utilisateur peut tenter d'accéder aux fichiers)
- Construction de chemin vulnérable

## Exemples pédagogiques de tests

### 1) Injection SQL sur la connexion
Dans le formulaire de connexion:
- username: `' OR '1'='1`
- password: `' OR '1'='1`

### 2) Injection SQL sur recherche utilisateur
Dans dashboard, recherche:
- `q = ' OR '1'='1`

## Arborescence

- `server.js`: serveur HTTP natif + routes
- `public/styles.css`: style
- `uploads/`: fichiers envoyés (créé automatiquement)
- `app.db`: base SQLite (créée automatiquement)

## Bonus CTF (idée)

Vous pouvez ajouter des `flags`:
- en base (`flags` table)
- déclenchés quand certaines failles sont exploitées
- visibles dans un tableau de score

Exemple de format:
- `FLAG{SQLI_LOGIN_BYPASS}`
- `FLAG{IDOR_FILE_ACCESS}`

## Important

Ne déployez pas cette application sur Internet.
