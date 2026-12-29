// Imitação da API do LPData para os testes, no nível da rede (MSW).
// Reproduz o que muda o comportamento do cliente: rotação do refresh token, 401 no reuso,
// os dois envelopes de erro, o 302 para quem não pede JSON e o 404 da landing page de outra conta.
import { http, HttpResponse } from "msw/http"
import { setupServer } from "msw/node"
import { env } from "@/env"

// confirmed: o e-mail foi confirmado. locked: sem confirmação há mais de 7 dias, a API recusa o
// login. unconfirmedEmail: o e-mail novo de uma troca, à espera da confirmação.
type User = {
  id: number
  email: string
  password: string
  confirmed: boolean
  locked: boolean
  unconfirmedEmail: string | null
}
type LoggedRequest = { method: string; path: string; headers: Headers; body: unknown }

// O registro como a API o serializa: todas as colunas da tabela landing_pages.
type LandingPageRecord = {
  id: number
  public_id: number
  name: string
  current_data: unknown
  allowed_hosts: string[]
  user_id: number
  created_at: string
  updated_at: string
}

// O asset como o AssetSerializer da API o devolve.
type AssetRecord = {
  id: number
  user_id: number
  filename: string
  content_type: string
  byte_size: number
  public_url: string
}

// O token de API como gravado. A API guarda só o digest; aqui o valor fica para os testes o
// conferirem, mas nunca sai numa listagem.
type ApiTokenRecord = {
  id: number
  user_id: number
  name: string
  created_at: string
  last_used_at: string | null
  token: string
}

type LandingPageParams = { name?: string; current_data?: unknown; allowed_hosts?: string[] }

const WARDEN_401 = { error: "You need to sign in or sign up before continuing." }
const INVALID_REFRESH = { errors: ["Invalid or expired refresh token"] }
const LANDING_PAGE_404 = { error: "Landing page not found" }
const ASSET_404 = { error: "Asset not found" }
const API_TOKEN_404 = { error: "Api token not found" }
const UNCONFIRMED = { errors: ["You have to confirm your email address before continuing."] }

export const url = (path: string) => `${env.apiBaseUrl}${path}`

// A API aceita a origem do dashboard no CORS, e o jsdom confere o cabeçalho como o navegador.
const CORS = { "Access-Control-Allow-Origin": window.location.origin }

function json(body: Parameters<typeof HttpResponse.json>[0], status = 200) {
  return HttpResponse.json(body, { status, headers: CORS })
}

function empty(status: number, headers: Record<string, string> = {}) {
  return new HttpResponse(null, { status, headers: { ...CORS, ...headers } })
}

// Lê um campo de arquivo do corpo multipart à mão, sem request.formData(): no Node 24, o parser
// do undici exige o File do próprio Node e recusa o File do jsdom que o app envia no teste
// (#28). Os bytes viram texto em latin1, um caractere por byte, para o tamanho bater.
async function multipartFile(request: Request, field: string) {
  const boundary = request.headers.get("Content-Type")?.match(/boundary=(?:"([^"]+)"|([^;]+))/)
  if (!boundary) return null
  const delimiter = `--${boundary[1] ?? boundary[2]}`
  const body = new TextDecoder("latin1").decode(await request.arrayBuffer())

  for (const part of body.split(delimiter)) {
    const headerEnd = part.indexOf("\r\n\r\n")
    if (headerEnd === -1) continue
    const headers = part.slice(0, headerEnd)
    const disposition = headers.match(/content-disposition:[^\r\n]*/i)?.[0] ?? ""
    const filename = disposition.match(/filename="([^"]*)"/)?.[1]
    if (!disposition.includes(`name="${field}"`) || filename === undefined) continue

    // O conteúdo termina no \r\n que antecede o próximo delimitador.
    const content = part.slice(headerEnd + 4, part.length - 2)
    return {
      // O nome vem em UTF-8: volta aos bytes e decodifica de novo.
      name: new TextDecoder().decode(Uint8Array.from(filename, (char) => char.charCodeAt(0))),
      type: headers.match(/content-type:\s*([^\r\n]*)/i)?.[1].trim() ?? "",
      size: content.length,
    }
  }
  return null
}

function createFakeApi() {
  let users: User[] = []
  let accessTokens = new Map<string, number>()
  let refreshTokens = new Map<string, number>()
  let expireNext = false
  let refusingRefreshes = false
  let refreshGate: Promise<void> | null = null
  let sequence = 0
  let log: LoggedRequest[] = []
  let landingPages: LandingPageRecord[] = []
  let landingPageSequence = 0
  let assets: AssetRecord[] = []
  let assetSequence = 0
  let apiTokens: ApiTokenRecord[] = []
  let apiTokenSequence = 0
  // Os tokens que os e-mails da API levariam: de confirmação e de redefinição de senha.
  let confirmationTokens = new Map<string, number>()
  let resetTokens = new Map<string, number>()
  let mailTokenSequence = 0

  function issueTokens(user: User) {
    sequence += 1
    const access = `access-${sequence}`
    const refresh = `refresh-${sequence}`
    // Um token "vencido" é emitido e nunca aceito, como um JWT que passou das 2 horas.
    if (expireNext) expireNext = false
    else accessTokens.set(access, user.id)
    refreshTokens.set(refresh, user.id)
    return {
      user: { id: user.id, email: user.email },
      access_token: access,
      refresh_token: refresh,
    }
  }

  function issueConfirmationToken(user: User) {
    mailTokenSequence += 1
    const token = `confirmar-${mailTokenSequence}`
    confirmationTokens.set(token, user.id)
    return token
  }

  function issueResetToken(user: User) {
    mailTokenSequence += 1
    const token = `redefinir-${mailTokenSequence}`
    resetTokens.set(token, user.id)
    return token
  }

  // A troca de senha encerra as sessões: os refresh tokens do usuário deixam de renovar.
  function revokeRefreshTokens(user: User) {
    refreshTokens = new Map([...refreshTokens].filter(([, id]) => id !== user.id))
  }

  // As validações de senha do Devise, com os erros por campo.
  function passwordErrors(password: string, confirmation: string) {
    const errors: Record<string, string[]> = {}
    if (password.length < 6) errors.password = ["is too short (minimum is 6 characters)"]
    if (password !== confirmation) errors.password_confirmation = ["doesn't match Password"]
    return errors
  }

  function bearerUser(request: Request) {
    const token = request.headers.get("Authorization")?.replace(/^Bearer /, "")
    const id = token ? accessTokens.get(token) : undefined
    return users.find((user) => user.id === id)
  }

  async function record(request: Request) {
    const text = await request.clone().text()
    log.push({
      method: request.method,
      path: new URL(request.url).pathname,
      headers: request.headers,
      // Só JSON vira objeto. Um multipart, como o envio de asset, fica como texto.
      body: !text ? undefined : isJson(request) ? JSON.parse(text) : text,
    })
  }

  function isJson(request: Request) {
    return request.headers.get("Content-Type")?.startsWith("application/json") ?? false
  }

  // Com o Accept do navegador, o Rails trata a requisição como navegação e redireciona.
  function wantsJson(request: Request) {
    return request.headers.get("Accept") === "application/json"
  }

  const redirect = () => empty(302, { Location: "/" })

  // As validações do modelo LandingPage, com as mensagens de full_messages do Rails. O contrato
  // do Documento de Conteúdo não é imitado: aqui só o documento nulo é recusado.
  function landingPageErrors(record: LandingPageRecord) {
    const errors: string[] = []
    if (!record.name?.trim()) errors.push("Name can't be blank")
    if (record.current_data == null) errors.push("Current data can't be blank")
    return errors
  }

  // Busca só entre as landing pages do usuário: a de outra conta é 404, como na API.
  function ownLandingPage(request: Request, id: unknown) {
    const user = bearerUser(request)
    if (!user) return { response: json(WARDEN_401, 401) }
    const found = landingPages.find((page) => page.id === Number(id) && page.user_id === user.id)
    if (!found) return { response: json(LANDING_PAGE_404, 404) }
    return { found }
  }

  // O before_validation do modelo: os hosts são gravados em minúsculas.
  function normalizeHosts(hosts: string[] | undefined) {
    return (hosts ?? []).map((host) => String(host).toLowerCase())
  }

  function buildLandingPage(userId: number, params: LandingPageParams): LandingPageRecord {
    landingPageSequence += 1
    const now = new Date().toISOString()
    return {
      id: landingPageSequence,
      public_id: 3400 + landingPageSequence,
      name: params.name ?? "",
      current_data: params.current_data ?? null,
      allowed_hosts: normalizeHosts(params.allowed_hosts),
      user_id: userId,
      created_at: now,
      updated_at: now,
    }
  }

  function buildAsset(userId: number, file: { name: string; type: string; size: number }) {
    assetSequence += 1
    return {
      id: assetSequence,
      user_id: userId,
      filename: file.name,
      content_type: file.type || "application/octet-stream",
      byte_size: file.size,
      public_url: `${env.apiBaseUrl}/rails/active_storage/blobs/redirect/${assetSequence}/${file.name}`,
    }
  }

  function buildApiToken(
    userId: number,
    name: string,
    { createdAt, lastUsedAt }: { createdAt?: string; lastUsedAt?: string } = {},
  ): ApiTokenRecord {
    apiTokenSequence += 1
    return {
      id: apiTokenSequence,
      user_id: userId,
      name,
      created_at: createdAt ?? new Date().toISOString(),
      last_used_at: lastUsedAt ?? null,
      token: `lpd_secreto-${apiTokenSequence}`,
    }
  }

  // O serializer da API: sem o valor do token e sem o dono.
  function serializedApiToken({ id, name, created_at, last_used_at }: ApiTokenRecord) {
    return { id, name, created_at, last_used_at }
  }

  const handlers = [
    // Preflight do CORS: só Authorization e Content-Type passam. Um cabeçalho próprio é recusado,
    // e o jsdom, como o navegador, não manda a requisição.
    http.options(url("/*"), () =>
      empty(204, {
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Authorization, Content-Type",
      }),
    ),

    http.all(url("/*"), async ({ request }) => {
      await record(request)
      if (!wantsJson(request)) return redirect()
    }),

    http.post(url("/auth/sign_up"), async ({ request }) => {
      const { user } = (await request.json()) as {
        user: { email: string; password: string; password_confirmation: string }
      }
      const errors: string[] = []
      if (users.some((existing) => existing.email === user.email))
        errors.push("Email has already been taken")
      if (user.password.length < 6) errors.push("Password is too short (minimum is 6 characters)")
      if (user.password !== user.password_confirmation)
        errors.push("Password confirmation doesn't match Password")
      if (errors.length) return json({ errors }, 422)

      const created = newUser(user.email, user.password)
      users.push(created)
      issueConfirmationToken(created)
      return json(issueTokens(created), 201)
    }),

    http.post(url("/auth/sign_in"), async ({ request }) => {
      const { user } = (await request.json()) as { user: { email: string; password: string } }
      const found = users.find(
        (existing) => existing.email === user.email && existing.password === user.password,
      )
      if (!found) return json({ errors: ["Invalid email or password"] }, 401)
      if (found.locked) return json(UNCONFIRMED, 401)
      return json(issueTokens(found))
    }),

    // Confirmação do e-mail, pelo token do link. Confirma também o e-mail novo de uma troca.
    http.get(url("/auth/confirmation"), ({ request }) => {
      const token = new URL(request.url).searchParams.get("confirmation_token") ?? ""
      const user = users.find((existing) => existing.id === confirmationTokens.get(token))
      if (!user) return json({ confirmation_token: ["is invalid"] }, 422)
      // O Devise guarda o token: um link já usado responde que o e-mail já foi confirmado.
      if (user.confirmed && !user.unconfirmedEmail)
        return json({ email: ["was already confirmed, please try signing in"] }, 422)
      if (user.unconfirmedEmail) user.email = user.unconfirmedEmail
      user.unconfirmedEmail = null
      user.confirmed = true
      user.locked = false
      return json({ id: user.id, email: user.email })
    }),

    // Reenvio do link. Modo paranoid: a resposta é a mesma, tenha o e-mail conta ou não.
    http.post(url("/auth/confirmation"), async ({ request }) => {
      const { user: params } = (await request.json()) as { user: { email: string } }
      const user = users.find((existing) => existing.email === params.email)
      if (user && !user.confirmed) issueConfirmationToken(user)
      return json({}, 201)
    }),

    http.post(url("/auth/password"), async ({ request }) => {
      const { user: params } = (await request.json()) as { user: { email: string } }
      const user = users.find((existing) => existing.email === params.email)
      if (user) issueResetToken(user)
      return json({}, 201)
    }),

    // Redefinição pelo token do link: uso único, sem login, e as sessões acabam.
    http.put(url("/auth/password"), async ({ request }) => {
      const { user: params } = (await request.json()) as {
        user: { reset_password_token: string; password: string; password_confirmation: string }
      }
      const user = users.find(
        (existing) => existing.id === resetTokens.get(params.reset_password_token),
      )
      if (!user) return json({ errors: { reset_password_token: ["is invalid"] } }, 422)
      const errors = passwordErrors(params.password, params.password_confirmation)
      if (Object.keys(errors).length) return json({ errors }, 422)
      resetTokens.delete(params.reset_password_token)
      user.password = params.password
      revokeRefreshTokens(user)
      return empty(204)
    }),

    // Troca de e-mail ou senha, com a senha atual. O e-mail novo espera a confirmação.
    http.put(url("/auth"), async ({ request }) => {
      const user = bearerUser(request)
      if (!user) return json(WARDEN_401, 401)
      const { user: params } = (await request.json()) as {
        user: {
          email?: string
          password?: string
          password_confirmation?: string
          current_password?: string
        }
      }
      if (params.current_password !== user.password)
        return json(
          {
            errors: {
              current_password: [params.current_password ? "is invalid" : "can't be blank"],
            },
          },
          422,
        )
      const errors = params.password
        ? passwordErrors(params.password, params.password_confirmation ?? "")
        : {}
      if (
        params.email !== undefined &&
        users.some((other) => other.email === params.email && other.id !== user.id)
      )
        errors.email = ["has already been taken"]
      if (Object.keys(errors).length) return json({ errors }, 422)
      if (params.email && params.email !== user.email) {
        user.unconfirmedEmail = params.email
        issueConfirmationToken(user)
      }
      if (params.password) {
        user.password = params.password
        revokeRefreshTokens(user)
      }
      return empty(204)
    }),

    http.post(url("/auth/refresh"), async ({ request }) => {
      const { refresh_token } = (await request.json()) as { refresh_token?: string }
      if (refreshGate) await refreshGate
      const id = refresh_token ? refreshTokens.get(refresh_token) : undefined
      const user = users.find((existing) => existing.id === id)
      if (!refresh_token || !user || refusingRefreshes) return json(INVALID_REFRESH, 401)
      // Uso único: a renovação invalida o refresh token usado.
      refreshTokens.delete(refresh_token)
      return json(issueTokens(user))
    }),

    http.get(url("/auth/me"), ({ request }) => {
      const user = bearerUser(request)
      if (!user) return json(WARDEN_401, 401)
      return json({ user: { id: user.id, email: user.email } })
    }),

    http.delete(url("/auth/sign_out"), async ({ request }) => {
      const { refresh_token } = (await request.json()) as { refresh_token?: string }
      if (refresh_token) refreshTokens.delete(refresh_token)
      const token = request.headers.get("Authorization")?.replace(/^Bearer /, "")
      if (token) accessTokens.delete(token)
      return empty(204)
    }),

    http.get(url("/manage/landing_pages"), ({ request }) => {
      const user = bearerUser(request)
      if (!user) return json(WARDEN_401, 401)
      return json({ landing_pages: landingPages.filter((page) => page.user_id === user.id) })
    }),

    http.post(url("/manage/landing_pages"), async ({ request }) => {
      const user = bearerUser(request)
      if (!user) return json(WARDEN_401, 401)
      const { landing_page } = (await request.json()) as { landing_page: LandingPageParams }
      const record = buildLandingPage(user.id, landing_page)
      const errors = landingPageErrors(record)
      if (errors.length) return json({ errors }, 422)
      landingPages.push(record)
      return json({ landing_page: record }, 201)
    }),

    http.get(url("/manage/landing_pages/:id"), ({ request, params }) => {
      const { found, response } = ownLandingPage(request, params.id)
      if (!found) return response
      return json({ landing_page: found })
    }),

    // Atualização parcial: só as chaves enviadas mudam.
    http.patch(url("/manage/landing_pages/:id"), async ({ request, params }) => {
      const { found, response } = ownLandingPage(request, params.id)
      if (!found) return response
      const { landing_page } = (await request.json()) as { landing_page: LandingPageParams }
      const updated = { ...found, ...landing_page, updated_at: new Date().toISOString() }
      if (landing_page.allowed_hosts)
        updated.allowed_hosts = normalizeHosts(landing_page.allowed_hosts)
      const errors = landingPageErrors(updated)
      if (errors.length) return json({ errors }, 422)
      landingPages = landingPages.map((page) => (page.id === found.id ? updated : page))
      return json({ landing_page: updated })
    }),

    http.delete(url("/manage/landing_pages/:id"), ({ request, params }) => {
      const { found, response } = ownLandingPage(request, params.id)
      if (!found) return response
      landingPages = landingPages.filter((page) => page.id !== found.id)
      return empty(204)
    }),

    http.get(url("/assets"), ({ request }) => {
      const user = bearerUser(request)
      if (!user) return json(WARDEN_401, 401)
      return json({ assets: assets.filter((asset) => asset.user_id === user.id) })
    }),

    // Envio em multipart, no campo asset[file]. Sem arquivo, o modelo recusa.
    http.post(url("/assets"), async ({ request }) => {
      const user = bearerUser(request)
      if (!user) return json(WARDEN_401, 401)
      const file = await multipartFile(request, "asset[file]")
      if (!file) return json({ errors: ["File must be attached"] }, 422)
      const record = buildAsset(user.id, file)
      assets.push(record)
      return json({ asset: record }, 201)
    }),

    http.delete(url("/assets/:id"), ({ request, params }) => {
      const user = bearerUser(request)
      if (!user) return json(WARDEN_401, 401)
      const found = assets.find(
        (asset) => asset.id === Number(params.id) && asset.user_id === user.id,
      )
      if (!found) return json(ASSET_404, 404)
      assets = assets.filter((asset) => asset.id !== found.id)
      return empty(204)
    }),

    // As rotas de token de API, na ordem de criação, como o index da API.
    http.get(url("/auth/api_tokens"), ({ request }) => {
      const user = bearerUser(request)
      if (!user) return json(WARDEN_401, 401)
      const own = apiTokens.filter((apiToken) => apiToken.user_id === user.id)
      return json({ api_tokens: own.map(serializedApiToken) })
    }),

    // O valor do token sai só nesta resposta. O modelo exige o nome e o limita a 100 caracteres.
    http.post(url("/auth/api_tokens"), async ({ request }) => {
      const user = bearerUser(request)
      if (!user) return json(WARDEN_401, 401)
      const { api_token } = (await request.json()) as { api_token: { name?: string } }
      const name = api_token.name ?? ""
      const errors: string[] = []
      if (!name.trim()) errors.push("Name can't be blank")
      if (name.length > 100) errors.push("Name is too long (maximum is 100 characters)")
      if (errors.length) return json({ errors }, 422)
      const record = buildApiToken(user.id, name)
      apiTokens.push(record)
      return json({ api_token: { ...serializedApiToken(record), token: record.token } }, 201)
    }),

    http.delete(url("/auth/api_tokens/:id"), ({ request, params }) => {
      const user = bearerUser(request)
      if (!user) return json(WARDEN_401, 401)
      const found = apiTokens.find(
        (apiToken) => apiToken.id === Number(params.id) && apiToken.user_id === user.id,
      )
      if (!found) return json(API_TOKEN_404, 404)
      apiTokens = apiTokens.filter((apiToken) => apiToken.id !== found.id)
      return empty(204)
    }),
  ]

  return {
    server: setupServer(...handlers),

    reset() {
      users = []
      accessTokens = new Map()
      refreshTokens = new Map()
      expireNext = false
      refusingRefreshes = false
      refreshGate = null
      sequence = 0
      log = []
      landingPages = []
      landingPageSequence = 0
      assets = []
      assetSequence = 0
      apiTokens = []
      apiTokenSequence = 0
      confirmationTokens = new Map()
      resetTokens = new Map()
      mailTokenSequence = 0
      userIdSequence = 0
    },

    // Cria uma landing page para o usuário, como uma criação anterior.
    createLandingPage(email: string, name: string, currentData: unknown = {}) {
      const user = users.find((existing) => existing.email === email)
      if (!user) throw new Error(`Usuário inexistente: ${email}`)
      const record = buildLandingPage(user.id, { name, current_data: currentData })
      landingPages.push(record)
      return record
    },

    // Cria um asset para o usuário, como um envio anterior.
    createAsset(email: string, filename: string, contentType: string, byteSize: number) {
      const user = users.find((existing) => existing.email === email)
      if (!user) throw new Error(`Usuário inexistente: ${email}`)
      const record = buildAsset(user.id, { name: filename, type: contentType, size: byteSize })
      assets.push(record)
      return record
    },

    // Cria um token de API para o usuário, como uma criação anterior.
    createApiToken(
      email: string,
      name: string,
      dates: { createdAt?: string; lastUsedAt?: string } = {},
    ) {
      const user = users.find((existing) => existing.email === email)
      if (!user) throw new Error(`Usuário inexistente: ${email}`)
      const record = buildApiToken(user.id, name, dates)
      apiTokens.push(record)
      return record
    },

    // Os tokens de API gravados, de todas as contas, com o valor.
    apiTokens() {
      return apiTokens
    },

    // Os assets gravados, de todas as contas.
    assets() {
      return assets
    },

    // As landing pages gravadas, de todas as contas.
    landingPages() {
      return landingPages
    },

    createUser(email: string, password: string, { locked = false } = {}) {
      const user = { ...newUser(email, password), confirmed: !locked, locked }
      users.push(user)
      return user
    },

    // O usuário como a API o guarda agora: e-mail, senha e confirmação.
    user(id: number) {
      const found = users.find((existing) => existing.id === id)
      if (!found) throw new Error(`Usuário inexistente: ${id}`)
      return found
    },

    // O token do último e-mail de confirmação enviado ao usuário, como se lido da caixa de entrada.
    confirmationTokenFor(email: string) {
      const user = users.find((existing) => existing.email === email)
      if (!user) throw new Error(`Usuário inexistente: ${email}`)
      return [...confirmationTokens].filter(([, id]) => id === user.id).at(-1)?.[0]
    },

    // O token do último e-mail de redefinição de senha enviado ao usuário.
    resetTokenFor(email: string) {
      const user = users.find((existing) => existing.email === email)
      if (!user) throw new Error(`Usuário inexistente: ${email}`)
      return [...resetTokens].filter(([, id]) => id === user.id).at(-1)?.[0]
    },

    // Abre uma sessão para o usuário, como um login anterior, e devolve o refresh token.
    openSession(email: string) {
      const user = users.find((existing) => existing.email === email)
      if (!user) throw new Error(`Usuário inexistente: ${email}`)
      return issueTokens(user).refresh_token
    },

    // Todo access token emitido até aqui vence, como depois de 2 horas.
    expireAccessTokens() {
      accessTokens = new Map()
    },

    // O próximo access token emitido já nasce vencido.
    expireNextAccessToken() {
      expireNext = true
    },

    // Recusa toda renovação, como se cada refresh token emitido já tivesse sido revogado.
    refuseRefreshes() {
      refusingRefreshes = true
    },

    // Segura as renovações no servidor até a função devolvida ser chamada.
    holdRefreshes() {
      let release = () => {}
      refreshGate = new Promise<void>((resolve) => {
        release = () => {
          refreshGate = null
          resolve()
        }
      })
      return release
    },

    // Os refresh tokens que ainda renovam uma sessão.
    validRefreshTokens() {
      return [...refreshTokens.keys()]
    },

    requests(method: string, path: string) {
      return log.filter((request) => request.method === method && request.path === path)
    },

    allRequests() {
      return log
    },
  }
}

function newUser(email: string, password: string): User {
  return {
    id: nextUserId(),
    email,
    password,
    confirmed: false,
    locked: false,
    unconfirmedEmail: null,
  }
}

let userIdSequence = 0
function nextUserId() {
  userIdSequence += 1
  return userIdSequence
}

export const fakeApi = createFakeApi()
