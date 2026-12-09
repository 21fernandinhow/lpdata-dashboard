import { Link } from "react-router-dom"

// A aba aberta da página inicial fica no endereço: ?aba=arquivos ou ?aba=tokens. Sem ela, Páginas.
export const HOME_TAB_PARAM = "aba"
export const ASSETS_TAB = "arquivos"
export const API_TOKENS_TAB = "tokens"

export type HomeTab = "landing-pages" | "assets" | "api-tokens"

// O valor de ?aba= de cada aba. Páginas é a aba sem o parâmetro.
const TAB_PARAMS: Record<HomeTab, string | null> = {
  "landing-pages": null,
  assets: ASSETS_TAB,
  "api-tokens": API_TOKENS_TAB,
}

const TAB_LABELS: Record<HomeTab, string> = {
  "landing-pages": "Páginas",
  assets: "Arquivos",
  "api-tokens": "Tokens",
}

// As abas da página inicial. Cada lista põe as próprias ferramentas na mesma linha, à direita.
export function HomeTabs({ current }: { current: HomeTab }) {
  return (
    <nav className="tabs" aria-label="Seções do dashboard">
      {(Object.keys(TAB_LABELS) as HomeTab[]).map((tab) => {
        const param = TAB_PARAMS[tab]
        return (
          <Link
            key={tab}
            to={{ pathname: "/", search: param ? `?${HOME_TAB_PARAM}=${param}` : "" }}
            className="tabs__tab"
            aria-current={current === tab ? "page" : undefined}
          >
            {TAB_LABELS[tab]}
          </Link>
        )
      })}
    </nav>
  )
}
