// shadcn/ui new-york-v4 pagination. Use buttons for local pages without URLs.
import type * as React from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

function Pagination({ ...props }: React.ComponentProps<"nav">) {
  return (
    <nav
      role="navigation"
      aria-label="pagination"
      data-slot="pagination"
      {...props}
    />
  )
}

function PaginationContent({
  ...props
}: React.ComponentProps<"ul">) {
  return (
    <ul
      data-slot="pagination-content"
      {...props}
    />
  )
}

function PaginationItem({ ...props }: React.ComponentProps<"li">) {
  return <li data-slot="pagination-item" {...props} />
}

function PaginationLink({ isActive, ...props }: React.ComponentProps<'button'> & { isActive?: boolean }) {
  return <button type="button" aria-current={isActive ? 'page' : undefined}
    data-slot="pagination-link" data-active={isActive} {...props} />
}

function PaginationPrevious({ children, ...props }: React.ComponentProps<'button'>) {
  return <PaginationLink {...props}><ChevronLeft /><span>{children}</span></PaginationLink>
}

function PaginationNext({ children, ...props }: React.ComponentProps<'button'>) {
  return <PaginationLink {...props}><span>{children}</span><ChevronRight /></PaginationLink>
}

export { Pagination, PaginationContent, PaginationItem, PaginationLink, PaginationPrevious, PaginationNext }
