# Agents IA de l'adjoint au responsable de production

Les agents travaillent sur les données du **Copilote d'atelier**
(https://claude.ai/artifact/9WJd1NzHsk4PnuxLf696CK), dont le code est dans `../copilote-atelier/`.

## L'équipe

| Agent | Domaine | Quand | Livrable | Propose des actions |
|---|---|---|---|---|
| Brief du matin | Animation terrain | Lun–sam, 5 h 45 | Support du point de 5 minutes | Oui (3 max) |
| Rapport hebdo | Reporting | Vendredi, 13 h 30 | Rapport pour les responsables de production | Non |
| Qualité | Qualité, 8D | À la demande | Pareto commenté + 8D (D1 à D4) sur le défaut n°1 | Oui (3 max) |
| Maintenance | Maintenance | Lundi, 7 h 15 | Machines critiques, pannes répétitives, préventif | Oui (3 max) |
| Sécurité | HSE | À la demande | Analyse des événements + causerie de 5 minutes | Oui (3 max) |
| Plan d'actions | Suivi, relances | Lundi, 7 h 15 | Messages de relance par responsable | Non |
| Équipe | Polyvalence | À la demande | Postes à risque + plan de formation sur 3 mois | Oui (3 max) |
| Chef d'orchestre | Revue complète | À la demande | Les 5 priorités de la semaine | Oui (5 max) |

## Deux façons de les faire travailler

1. **À la demande**, depuis l'onglet « Agents IA » du Copilote : un clic sur « Lancer ».
   L'agent lit les données, rédige son livrable et propose des actions.
   Vous cliquez « Ajouter au plan » ou « Ignorer » : rien n'entre dans le plan sans vous.
2. **Automatiquement**, en tâches planifiées Claude (consignes dans `planifies/`).
   L'agent dépose son livrable dans l'historique du Copilote (marqué « automatique »)
   et prépare un **brouillon** de mail Gmail. Il n'envoie jamais rien lui-même.

## Règles communes à tous les agents

- Ne jamais inventer un chiffre : si une donnée manque, le dire et indiquer quoi vérifier sur le terrain.
- Sécurité d'abord, puis qualité client, puis TRS.
- Toute action proposée a un responsable, une échéance et une justification.
- L'humain valide : pas d'envoi de mail, pas d'action ajoutée au plan sans accord.

## D'où viennent les données

Les fichiers Excel de l'atelier (modèle : `copilote-atelier/modele-copilote-atelier.xlsx`) sont
importés dans le Copilote par l'onglet « Import Excel ». Les colonnes sont reconnues automatiquement,
les équipes d'une même journée sont additionnées, et un réimport met à jour sans créer de doublon.
Les agents ne lisent que la base du Copilote : un fichier non importé leur reste invisible.

## Où sont les données

Base de données du Copilote, artifact `44e089ae-419d-429b-9c2c-e4cf444b0ad4` :

| Collection | Contenu | Champs |
|---|---|---|
| `config/main` (document) | Réglages | site, target (objectif TRS %), lastAccident, lines [{id, name, rate}], people, posts, skills {"nom\|poste": 0-4} |
| `prod` | Production journalière | date, line, open (min), down (min), produced, good |
| `actions` | Plan d'actions | what, who, due, domain, status (À faire / En cours / Fait) |
| `defects` | Défauts | date, line, type, qty, comment |
| `breakdowns` | Pannes | date, line, machine, dur (min), cause, status (Ouverte / Réparée) |
| `safety` | Sécurité | date, kind, where, desc, action |
| `runs` | Livrables des agents | id, agent, date (ISO), text, proposals [], source (manuel / planifié) |

TRS = disponibilité × performance × qualité, avec disponibilité = (open − down) / open,
performance = produced / ((open − down) / 60 × cadence de la ligne), qualité = good / produced.
