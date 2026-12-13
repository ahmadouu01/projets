# LingeTrace — Traçabilité du linge

Application web de suivi du linge pour une **blanchisserie industrielle en
location-entretien** (hôtels, cliniques, restaurants, industries).
HTML/CSS/JS natif, sans serveur ni installation : les données restent sur
l'appareil (localStorage) et l'application fonctionne **sans internet**.

## Principe

Chaque article (drap, serviette, blouse…) porte une **étiquette code-barres
unique** (ex. `DRP-000124`). Il est scanné à chaque étape du circuit :

```
Stock usine → Livraison → Chez le client → Collecte → Tri → Lavage
            → Séchage → Repassage / Pliage → Prêt à livrer → Livraison…
```

À tout moment, vous savez **où est chaque article, chez quel client, combien
de fois il a été lavé, et ce qui a été perdu**.

## Fonctionnalités

- **Tableau de bord** : linge par étape, chez les clients, en usine, prêts à
  livrer, lavés du jour, pertes en FCFA, derniers mouvements.
- **Poste de scan** : choix de l'étape, puis scan en série avec une douchette
  code-barres, un lecteur RFID en mode clavier, la caméra du téléphone
  (Chrome Android) ou la saisie manuelle. Signal sonore et vibration.
  - Alertes : code inconnu, doublon, saut d'étape, linge d'un autre client,
    fin de vie atteinte, article perdu retrouvé.
  - Chaque lavage scanné ajoute 1 au compteur de lavages de l'article.
  - **Bon de livraison / bon de collecte** imprimable avec quantités par
    article et signatures (fini les litiges sur les quantités).
- **Alertes** :
  - *Linge dormant* : chez le client depuis plus de N jours (risque de perte).
  - *Fin de vie* : article proche de son nombre de lavages maximal.
- **Linge** : recherche et filtres (article, client, étape, alertes), fiche
  article avec code-barres et historique complet, réaffectation, déclaration
  de perte ou réforme.
- **Clients** : parc de linge par article (chez le client / en usine),
  linge dormant, pertes à refacturer, **rapport de parc imprimable**.
- **Types d'articles** : code, nombre de lavages max, prix de remplacement
  (FCFA), poids.
- **Étiquettes** : planches A4 de 24 étiquettes code-barres (Code 128) par
  lot, par sélection ou par liste de codes.
- **Sauvegarde** : export / import JSON, export CSV pour Excel.
- **Données de démonstration** (entreprises fictives) pour essayer l'outil.

## Lancer l'application

```bash
python3 -m http.server 8000
# puis ouvrez http://localhost:8000/linge/
```

Sur téléphone, ouvrez l'adresse dans Chrome puis « Ajouter à l'écran
d'accueil » : l'application s'installe et fonctionne hors connexion.
Le scan par caméra demande une connexion **https** (ou `localhost`).

## Matériel conseillé

- **Douchette code-barres** USB ou Bluetooth : elle se comporte comme un
  clavier, rien à configurer.
- **Étiquettes textiles thermocollantes** résistantes au lavage industriel.
- Plus tard : **puces RFID UHF** cousues dans le linge et lecteur RFID en
  mode clavier, pour lire un sac entier sans le vider.

## Limites actuelles et évolutions possibles

- Les données sont sur un seul appareil : pour plusieurs postes (chauffeurs,
  usine, bureau), il faudra une base de données en ligne partagée.
- Suivi des kilos traités par jour (le poids par article est déjà saisi).
- Facturation automatique depuis les livraisons, envoi des bons par WhatsApp.

## Structure

```
linge/
├── index.html            # structure de l'application
├── css/app.css           # styles (écran, mobile, impression)
├── js/app.js             # données, scan, vues, impression
├── js/code128.js         # générateur de codes-barres Code 128 (SVG)
├── sw.js                 # service worker (mode hors connexion)
├── manifest.webmanifest  # installation sur l'écran d'accueil
└── icon.svg
```
