# Tâche planifiée : agents maintenance et plan d'actions

Quand : le lundi à 7 h 15 (heure de Paris). Deux livrables, deux documents `runs`
(agents `maint` puis `relance`), un seul brouillon de mail qui les réunit.

Agent maintenance : machines critiques sur 30 jours (temps d'arrêt et fréquence), pannes
répétitives et causes communes, impact sur le TRS, propositions de maintenance préventive,
ordre du jour d'un point de 15 minutes avec la maintenance. Au plus 3 actions proposées.

Agent plan d'actions : état du plan (ouvertes, en retard, par domaine), puis pour chaque
responsable en retard un message de relance court et respectueux prêt à envoyer, et les
actions à clôturer ou à replanifier. Pas de proposition d'action.

Brouillon de mail : objet « Atelier : maintenance et relances du <date> ».

## Méthode commune

1. Lis les données du Copilote d'atelier avec les outils claude-artifacts (`db_get`, `db_list`), artifact `44e089ae-419d-429b-9c2c-e4cf444b0ad4` : le document `config/main`, puis les collections utiles (voir `agents/README.md` pour les champs).
2. Si la base est vide ou si aucune production n'a été saisie depuis 3 jours, ne rédige rien d'autre qu'un court livrable qui le signale, et arrête-toi là.
3. Calcule les indicateurs toi-même (TRS = disponibilité × performance × qualité). N'invente aucun chiffre.
4. Rédige le livrable en français, en texte brut, court, avec des titres simples et des tirets.
5. Dépose-le dans le Copilote avec `db_write` : un document dans la collection `runs`, id `auto-<agent>-<AAAAMMJJ>`, champs `{id, agent, date (ISO), text, proposals, source: "planifié"}`. Une proposition d'action a la forme `{id, what, who, due (AAAA-MM-JJ), domain, why, state: "new"}` : l'adjoint la validera dans l'onglet Agents IA. N'écris dans aucune autre collection.
6. Crée un **brouillon** Gmail (jamais un envoi) avec le livrable et le lien https://claude.ai/artifact/9WJd1NzHsk4PnuxLf696CK.
7. Termine par une ligne de compte rendu : ce qui a été déposé, ce qui manquait.
