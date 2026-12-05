import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { startBridge } from "./bridge.mjs";
import { ensureToken } from "./pairing.mjs";
import { shops } from "./extension/shops.js";

if (process.argv[2] === "associer") {
  console.log(await ensureToken());
  process.exit(0);
}

const bridge = await startBridge(await ensureToken());
const server = new McpServer({ name: "miam", version: "0.1.0" }, {
  instructions: [
    "Miam recherche des offres anti-gaspi et prépare des paniers en livraison dans le profil Chrome associé.",
    "Pour des courses variées, appelle chercher_offres avec une liste recherche et une limite par groupe. Le signe | sépare les alternatives d’un groupe. Utilise inclurePanier pour intégrer le panier existant.",
    "Compare les offres retenues en un appel comparer_prix avec ids. Les relevés sont datés, hors promotion et liés au même code-barres. inclureFiches permet de récupérer aussi leur fiche.",
    "Prépare un panier par boutique avec preparer_panier, des quantités, des plafonds unitaires et un budget total livraison comprise. Les prix sont en centimes d’euro. Utilise les identifiants retournés dans les 15 dernières minutes.",
    "Après un ajout confirmé, utilise le lien et le total retournés. Si le résultat est indéterminé ou à vérifier, lis le panier avant un nouvel ajout. Le client choisit son créneau et effectue le paiement sur la boutique.",
  ].join("\n"),
});
const amount = z.number().int().min(0).max(1_000_000);
const positiveAmount = amount.refine(value => value > 0, "Montant strictement positif.");
const sources = Object.keys(shops);
const offerId = z.string().regex(new RegExp(`^(?:(?:${sources.join("|")})-[a-z0-9]{1,13}|\\d{1,20})$`))
  .describe("Identifiant renvoyé par chercher_offres.");
const boutique = z.enum(Object.keys(shops));
const selectionBoutiques = {
  boutique: z.enum([...sources, "toutes"]).optional(),
  boutiques: z.union([z.literal("toutes"), z.array(boutique).min(1).max(sources.length)]).optional()
    .describe("Liste de boutiques ou toutes. Par défaut : toutes."),
};
const pagesCatalogue = {
  page: z.number().int().min(1).max(30).optional(),
  nombrePages: z.number().int().min(1).max(5).optional().describe("Nombre de pages à lire à partir de page."),
};
const rayon = z.string().regex(/^[a-z0-9][a-z0-9_-]{0,159}$/);
const categorieCatalogue = z.union([rayon, z.array(rayon).min(1).max(5)]).optional()
  .describe("Un ou plusieurs identifiants de lister_rayons dans une seule boutique.");
const rechercheProduit = z.string().trim().min(1).max(120);
const gtin = z.string().regex(/^(?:\d{8}|\d{12,14})$/);

function register(name, title, description, inputSchema, readOnlyHint) {
  server.registerTool(name, {
    title,
    description,
    inputSchema,
    annotations: {
      readOnlyHint,
      destructiveHint: false,
      idempotentHint: readOnlyHint,
      openWorldHint: true,
    },
  }, async (input, { signal }) => {
    try {
      const value = await bridge.run(name, input, signal);
      return { content: [{ type: "text", text: JSON.stringify(value) }], structuredContent: value };
    } catch (error) {
      return { isError: true, content: [{ type: "text", text: error.message }] };
    }
  });
}

register("lister_boutiques", "Lister les boutiques anti-gaspi",
  "Renvoie les boutiques et plateformes, leurs conditions de livraison et la disponibilité du catalogue et du panier dans Miam.", {}, true);

register("lister_rayons", "Lister les rayons",
  "Relève les catégories et sous-catégories publiées dans les menus des boutiques. Par défaut, liste les rayons de toutes les boutiques, groupés par boutique.", {
    ...selectionBoutiques,
  }, true);

register("chercher_offres", "Chercher des offres anti-gaspi",
  "Cherche dans toutes les boutiques par défaut. Accepte plusieurs recherches en une seule lecture des pages, avec un résultat et une limite par recherche et par boutique. Pour cibler des rayons, sélectionne une seule boutique et utilise les identifiants de lister_rayons.", {
    ...selectionBoutiques,
    recherche: z.union([rechercheProduit, z.array(rechercheProduit).min(1).max(6)]).optional()
      .describe("Une recherche ou une liste de groupes indépendants. | sépare les alternatives d’un groupe."),
    categorie: categorieCatalogue,
    prixMaxCentimes: positiveAmount.optional(),
    remiseMinPourcent: z.number().int().min(0).max(100).optional(),
    ...pagesCatalogue,
    limite: z.number().int().min(1).max(30).optional(),
    inclurePanier: z.boolean().optional().describe("Ajoute le panier actuel à la réponse si la boutique le permet."),
  }, true);

register("lister_packs", "Lister les lots, packs et colis anti-gaspi",
  "Liste les lots, packs, paniers, colis et assortiments de toutes les boutiques par défaut. Accepte aussi une boutique ou une sélection. Indique les pages parcourues et le nombre de correspondances. Parcourt trois pages par défaut et peut reprendre aux pages suivantes.", {
    ...selectionBoutiques,
    categorie: categorieCatalogue,
    ...pagesCatalogue,
    prixMaxCentimes: positiveAmount.optional(),
    limite: z.number().int().min(1).max(100).optional(),
  }, true);

register("consulter_fiches", "Consulter les fiches produit",
  "Lit la description, le code-barres et, chez Willy, la composition et les allergènes publiés. Accepte jusqu’à six identifiants d’offres récentes.", {
    ids: z.array(offerId).min(1).max(6),
  }, true);

register("comparer_prix", "Comparer avec des prix relevés indépendamment",
  "Compare un article ou jusqu’à six offres ou codes-barres en lot. Retourne les minima hors promotion des grandes enseignes en France et à 25 km autour de l’adresse enregistrée, avec des erreurs indépendantes pour chaque article.", {
    id: offerId.optional(),
    codeBarres: gtin.optional(),
    ids: z.array(offerId).min(1).max(6).optional(),
    codesBarres: z.array(gtin).min(1).max(6).optional(),
    inclureFiches: z.boolean().optional().describe("Inclut les fiches marchandes déjà lues pour les identifiants d’offres."),
    prixOffreCentimes: positiveAmount.optional(),
    enseigne: z.string().trim().min(1).max(60).optional(),
    joursMax: z.number().int().min(1).max(365).optional(),
  }, true);

register("lire_panier", "Lire le panier de la boutique",
  "Lit le panier du navigateur chez Willy, My American Shop ou Les Saisons, son sous-total et les frais estimés pour l’adresse dans Miam.", {
    boutique: z.enum(sources.filter(key => shops[key].panierMiam)).optional(),
  }, true);

register("preparer_panier", "Ajouter des offres au panier de la boutique",
  "Ajoute les quantités indiquées au panier de la session utilisateur. Exige des identifiants de recherche récents, un prix maximum par article et un budget total avec livraison pour le panier entier. Renvoie le lien du panier pour reprendre la commande manuellement. Après une réponse indéterminée, appelle lire_panier avant toute nouvelle tentative.", {
    boutique: boutique.optional().describe("Boutique attendue. Miam peut aussi la déduire des identifiants."),
    budgetTotalCentimes: positiveAmount,
    articles: z.array(z.object({
      id: offerId,
      quantite: z.number().int().min(1).max(20),
      prixMaxUnitaireCentimes: positiveAmount,
    })).min(1).max(20),
  }, false);

server.server.onclose = () => bridge.close();
process.stdin.once("end", () => void server.close());
await server.connect(new StdioServerTransport());
