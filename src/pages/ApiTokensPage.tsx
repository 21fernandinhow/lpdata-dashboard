import { isAxiosError } from "axios"
import { useCallback, useEffect, useId, useRef, useState } from "react"
import {
  createApiToken,
  listApiTokens,
  revokeApiToken,
  type ApiToken,
  type CreatedApiToken,
} from "@/api/api-tokens"
import { userMessage } from "@/api/errors"
import { useLoad } from "@/api/use-load"
import { CopyButton } from "@/components/CopyButton"
import { DocsLink } from "@/components/DocsLink"
import { ErrorState } from "@/components/ErrorState"
import { FormDialog } from "@/components/FormDialog"
import { FormDialogError } from "@/components/form-dialog-error"
import { HomeTabs } from "@/components/HomeTabs"
import { Icon } from "@/components/Icon"
import { Loader } from "@/components/Loader"
import { Tooltip } from "@/components/Tooltip"
import { useApi } from "@/session/context"

const MCP_DOCS = "https://lpdata.io/mcp-server"

// O modelo limita o nome a 100 caracteres. O campo corta antes, e o 422 que sobra é o nome em
// branco.
const NAME_MAX_LENGTH = 100
const BLANK_NAME = "Dê um nome ao token, como o lugar onde ele vai ser usado."

const date = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short" })

// Os tokens de API da conta: credenciais de longa duração para o servidor MCP, o envio de
// arquivos do agente e scripts. A API não devolve o valor de um token existente nem renomeia,
// então a tela só cria, lista e revoga (ADR 0002).
export default function ApiTokensPage() {
  const api = useApi()
  const createDialog = useRef<HTMLDialogElement>(null)
  const revokeDialog = useRef<HTMLDialogElement>(null)
  const [created, setCreated] = useState<CreatedApiToken | null>(null)
  const [revoking, setRevoking] = useState<ApiToken | null>(null)
  const load = useCallback((signal: AbortSignal) => listApiTokens(api, signal), [api])
  const { state, reload, replace } = useLoad(load)

  async function create(form: FormData) {
    if (state.status !== "loaded") return
    try {
      const token = await createApiToken(api, String(form.get("name")))
      // A lista guarda o registro sem o valor, como a API o lista.
      const { id, name, created_at, last_used_at } = token
      replace([...state.data, { id, name, created_at, last_used_at }])
      setCreated(token)
    } catch (error) {
      if (isAxiosError(error) && error.response?.status === 422) {
        throw new FormDialogError(BLANK_NAME)
      }
      throw error
    }
  }

  async function revoke() {
    if (!revoking || state.status !== "loaded") return
    await revokeApiToken(api, revoking.id)
    replace(state.data.filter((token) => token.id !== revoking.id))
  }

  if (state.status === "loading") return <Loader />
  if (state.status === "failed") {
    return (
      <ErrorState
        title="Não foi possível carregar os tokens de API"
        message={userMessage(state.error)}
        action={{ label: "Tentar de novo", onClick: reload }}
      />
    )
  }

  // A API lista na ordem de criação: os mais novos primeiro, para o criado aparecer no topo.
  const tokens = [...state.data].sort((a, b) => b.id - a.id)

  return (
    <section className="api-tokens">
      <header className="home-bar">
        <h2 className="visually-hidden">Tokens de API</h2>
        <HomeTabs current="api-tokens" />
      </header>

      <div className="home-actions">
        <button
          type="button"
          className="button button--ghost"
          onClick={() => createDialog.current?.showModal()}
        >
          <Icon>
            <path d="M9 3.75V14.25" />
            <path d="M3.75 9H14.25" />
          </Icon>
          Novo token
        </button>
        <DocsLink href={MCP_DOCS}>Como conectar um agente</DocsLink>
      </div>

      <p className="api-tokens__text">
        Um token de API conecta um agente de IA, como o Claude Code, ou um script à sua conta. Ele
        dá o mesmo acesso que a sua conta e não expira: revogue o que não usar mais.
      </p>

      {tokens.length === 0 ? (
        <p className="api-tokens__empty">Você ainda não criou tokens de API.</p>
      ) : (
        <ul className="api-tokens__list" aria-label="Tokens de API">
          {tokens.map((token) => (
            <ApiTokenItem
              key={token.id}
              token={token}
              onRevoke={() => {
                setRevoking(token)
                revokeDialog.current?.showModal()
              }}
            />
          ))}
        </ul>
      )}

      <FormDialog ref={createDialog} title="Novo token" submitLabel="Criar" onSubmit={create}>
        <p className="form-dialog__text">
          Use um nome que diga onde o token vai ser usado, para saber qual revogar depois.
        </p>
        <label className="field">
          <span>Nome</span>
          <input
            name="name"
            autoComplete="off"
            placeholder="Claude Code no notebook"
            maxLength={NAME_MAX_LENGTH}
            required
          />
        </label>
      </FormDialog>

      <CreatedTokenDialog token={created} onClose={() => setCreated(null)} />

      <FormDialog ref={revokeDialog} title="Revogar token" submitLabel="Revogar" onSubmit={revoke}>
        <p className="form-dialog__text">
          <strong>{revoking?.name}</strong> deixa de valer. Os agentes e scripts que usam este token
          param de funcionar na hora. Isso não pode ser desfeito.
        </p>
      </FormDialog>
    </section>
  )
}

function ApiTokenItem({ token, onRevoke }: { token: ApiToken; onRevoke: () => void }) {
  const lastUse = token.last_used_at
    ? `Último uso em ${date.format(new Date(token.last_used_at))}`
    : "Nunca usado"

  return (
    <li className="api-token">
      <div className="api-token__info">
        <span className="api-token__name">{token.name}</span>
        <span className="api-token__meta">
          Criado em {date.format(new Date(token.created_at))} · {lastUse}
        </span>
      </div>
      <Tooltip label={`Revogar ${token.name}`}>
        {(tooltipId) => (
          <button
            type="button"
            className="button button--ghost button--icon"
            aria-labelledby={tooltipId}
            onClick={onRevoke}
          >
            <Icon>
              <path d="M3 4.75H15" />
              <path d="M7 4.75V2.75H11V4.75" />
              <path d="M4.5 4.75L5.25 15.25H12.75L13.5 4.75" />
              <path d="M7.5 8V12" />
              <path d="M10.5 8V12" />
            </Icon>
          </button>
        )}
      </Tooltip>
    </li>
  )
}

// O token recém-criado, mostrado uma única vez. Ao fechar, por qualquer caminho, o valor sai da
// memória da tela, e a API não o devolve mais.
function CreatedTokenDialog({
  token,
  onClose,
}: {
  token: CreatedApiToken | null
  onClose: () => void
}) {
  const titleId = useId()
  const ref = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    if (token) ref.current?.showModal()
  }, [token])

  return (
    <dialog ref={ref} className="form-dialog" aria-labelledby={titleId} onClose={onClose}>
      {token && (
        <div className="form-dialog__form">
          <h2 id={titleId} className="form-dialog__title">
            Token criado
          </h2>
          <p className="form-dialog__text">
            Copie o token de <strong>{token.name}</strong> agora: ele não vai aparecer de novo. Se
            você perder o token, revogue este e crie outro.
          </p>
          <div className="api-tokens__value">
            <code>{token.token}</code>
            <CopyButton value={token.token} label="Copiar token" />
          </div>
          <div className="form-dialog__actions">
            <button
              type="button"
              className="button button--primary"
              onClick={() => ref.current?.close()}
            >
              Copiei o token
            </button>
          </div>
        </div>
      )}
    </dialog>
  )
}
