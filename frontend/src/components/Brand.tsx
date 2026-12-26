import { Layers2 } from 'lucide-react'
import { Link } from 'react-router'

export function Brand() {
  return (
    <Link to="/" reloadDocument className="brand" aria-label="KEI Fabric 首页">
      <span className="brand-icon">
        <Layers2 size={20} strokeWidth={2} />
      </span>
      <strong>
        KEI <span>Fabric</span>
      </strong>
    </Link>
  )
}
