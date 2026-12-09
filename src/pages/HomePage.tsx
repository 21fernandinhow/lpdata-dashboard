import { useState } from "react"
import { useSearchParams } from "react-router-dom"
import { DocsLink } from "@/components/DocsLink"
import { API_TOKENS_TAB, ASSETS_TAB, HOME_TAB_PARAM, type HomeTab } from "@/components/HomeTabs"
import { ApiTokensPage, AssetsPage, LandingPagesPage } from "@/pages/lazy-pages"

const DASHBOARD_DOCS = "https://lpdata.io/dashboard"

// A aba que o valor de ?aba= abre. Um valor desconhecido abre Páginas.
function homeTabFrom(param: string | null): HomeTab {
  if (param === ASSETS_TAB) return "assets"
  if (param === API_TOKENS_TAB) return "api-tokens"
  return "landing-pages"
}

// A página inicial: uma intro e, pela aba no endereço, as páginas, os arquivos ou os tokens de
// API da conta.
export default function HomePage() {
  const [searchParams] = useSearchParams()
  const tab = homeTabFrom(searchParams.get(HOME_TAB_PARAM))
  // Uma aba carrega na primeira vez que abre e depois fica montada, só escondida: trocar de aba
  // não repete a requisição. Sair da página inicial descarta todas, e voltar recarrega.
  const [opened, setOpened] = useState<ReadonlySet<HomeTab>>(() => new Set([tab]))
  if (!opened.has(tab)) setOpened(new Set(opened).add(tab))

  return (
    <div className="home">
      <header className="home__intro">
        <h1 className="home__title">Seu conteúdo</h1>
        <p className="home__text">
          Aqui ficam as páginas e os arquivos da sua conta no LPData. Em <strong>Páginas</strong>,
          crie uma landing page e abra-a para editar os textos, números, links e imagens dela. Em{" "}
          <strong>Arquivos</strong>, envie imagens e outros arquivos e copie o endereço de cada um
          para usar nas páginas. Em <strong>Tokens</strong>, crie a chave que conecta um agente de
          IA ou um script à sua conta.
        </p>
        <DocsLink href={DASHBOARD_DOCS}>Como usar o Dashboard</DocsLink>
      </header>
      {opened.has("landing-pages") && (
        <div hidden={tab !== "landing-pages"}>
          <LandingPagesPage />
        </div>
      )}
      {opened.has("assets") && (
        <div hidden={tab !== "assets"}>
          <AssetsPage />
        </div>
      )}
      {opened.has("api-tokens") && (
        <div hidden={tab !== "api-tokens"}>
          <ApiTokensPage />
        </div>
      )}
    </div>
  )
}
