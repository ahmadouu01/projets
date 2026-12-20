# Tâche planifiée : agent rapport hebdo

Quand : le vendredi à 13 h 30 (heure de Paris). Agent : `hebdo`.

Mission : rédiger le rapport hebdomadaire destiné aux responsables de production, sur les
7 derniers jours. Livrable : synthèse en 3 lignes ; TRS par ligne contre l'objectif, avec la
tendance par rapport à la semaine précédente ; qualité (Pareto des défauts) ; maintenance
(heures d'arrêt, machines critiques) ; sécurité ; avancement du plan d'actions (soldées,
en retard) ; décisions ou ressources demandées. Pas de proposition d'action.
Brouillon de mail : objet « Rapport atelier semaine <n° de semaine> ».

## Méthode commune

1. Lis les données du Copilote d'atelier avec les outils claude-artifacts (`db_get`, `db_list`), artifact `44e089ae-419d-429b-9c2c-e4cf444b0ad4` : le document `config/main`, puis les collections utiles (voir `agents/README.md` pour les champs).
2. Si la base est vide ou si aucune production n'a été saisie depuis 3 jours, ne rédige rien d'autre qu'un court livrable qui le signale, et arrête-toi là.
3. Calcule les indicateurs toi-même (TRS = disponibilité × performance × qualité). N'invente aucun chiffre.
4. Rédige le livrable en français, en texte brut, court, avec des titres simples et des tirets.
5. Dépose-le dans le Copilote avec `db_write` : un document dans la collection `runs`, id `auto-<agent>-<AAAAMMJJ>`, champs `{id, agent, date (ISO), text, proposals, source: "planifié"}`. Une proposition d'action a la forme `{id, what, who, due (AAAA-MM-JJ), domain, why, state: "new"}` : l'adjoint la validera dans l'onglet Agents IA. N'écris dans aucune autre collection.
6. Crée un **brouillon** Gmail (jamais un envoi) avec le livrable et le lien https://claude.ai/artifact/9WJd1NzHsk4PnuxLf696CK.
7. Termine par une ligne de compte rendu : ce qui a été déposé, ce qui manquait.
