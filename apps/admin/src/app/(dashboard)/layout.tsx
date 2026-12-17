import { AdminSessionProvider } from '@/components/providers/AdminSessionProvider'
import { cookies } from 'next/headers'
import AppSideBar from '@/components/AppSideBar'
import NavBar from '@/components/NavBar'
import { ThemeProvider } from '@/components/providers/ThemeProvider'
import { SidebarProvider } from '@/components/ui/sidebar'
import { QueryProvider } from '@/components/providers/QueryProvider'
import { ToastContainer } from 'react-toastify'

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  const cookieStore = await cookies()
  const defaultOpen = cookieStore.get('sidebar_state')?.value === 'true'

  return (
    <QueryProvider>
      <AdminSessionProvider>
        <div className="flex">
          <ThemeProvider
            attribute="class"
            defaultTheme="system"
            enableSystem
            disableTransitionOnChange
          >
            <SidebarProvider defaultOpen={defaultOpen}>
              <AppSideBar />
              <main className="min-w-0 flex-1">
                <NavBar />
                <div className="px-4">{children}</div>
              </main>
            </SidebarProvider>
          </ThemeProvider>
        </div>
      </AdminSessionProvider>
      <ToastContainer position="bottom-right" />
    </QueryProvider>
  )
}
