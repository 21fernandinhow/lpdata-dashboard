import { Link } from "react-router-dom"
import { Icon } from "@/components/Icon"
import { Tooltip } from "@/components/Tooltip"
import { useSession } from "@/session/context"

// A conta, no cabeçalho, entre o tema e a saída: leva à troca de e-mail e senha.
export function AccountLink() {
  const { status } = useSession()
  if (status !== "signed-in") return null

  return (
    <Tooltip label="Conta">
      {(tooltipId) => (
        <Link to="/account" className="account-link" aria-labelledby={tooltipId}>
          <Icon>
            <circle cx="9" cy="6" r="3.25" />
            <path d="M3.25 15.25C3.25 12.6266 5.82436 10.75 9 10.75C12.1756 10.75 14.75 12.6266 14.75 15.25" />
          </Icon>
        </Link>
      )}
    </Tooltip>
  )
}
