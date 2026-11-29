import {
  SidebarGroup,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"

export function NavDocuments({
  items,
  currentPath,
  onNavigate,
}: {
  items: {
    name: string
    url: string
    icon: React.ReactNode
  }[]
  currentPath: string
  onNavigate: (path: string) => void
}) {
  return (
    <SidebarGroup className="group-data-[collapsible=icon]:hidden">
      <SidebarGroupLabel>Playground</SidebarGroupLabel>
      <SidebarMenu>
        {items.map((item) => (
          <SidebarMenuItem key={item.name}>
            <SidebarMenuButton asChild isActive={currentPath === item.url}>
              <a
                href={item.url}
                onClick={(event) => {
                  event.preventDefault()
                  onNavigate(item.url)
                }}
              >
                {item.icon}
                <span>{item.name}</span>
              </a>
            </SidebarMenuButton>
          </SidebarMenuItem>
        ))}
      </SidebarMenu>
    </SidebarGroup>
  )
}
