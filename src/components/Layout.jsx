import React, { useState } from 'react';
import { Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import { useAppAuth } from '@/lib/AppAuthContext';
import {
  LayoutDashboard,
  MessageSquare,
  BookOpen,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  LogOut,
  User,
  Menu,
  ClipboardList,
  BarChart3,
  Award,
  TrendingUp,
  ExternalLink,
  HelpCircle,
  Gauge,
} from 'lucide-react';
import { cn } from '@/lib/utils';

const navItems = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, path: '/', rbac: 'dashboard' },
  {
    key: 'management-dashboard',
    label: 'Management Dashboard',
    icon: Gauge,
    path: '/management-dashboard',
    rbac: ['task_management', 'qc_records', 'qc_monthly'],
  },
  { key: 'tutor-admin', label: 'Tutor Administration', icon: BarChart3, path: '/tutor-admin', rbac: 'task_management' },
  {
    key: 'tutor-central',
    label: 'Tutor Central',
    icon: Award,
    rbac: ['task_management', 'qc_records', 'qc_monthly'],
    children: [
      { label: 'Tutor Metric', path: '/tutor-central/metric', rbac: ['task_management', 'qc_records', 'qc_monthly'] },
      { label: 'Discipline', path: '/tutor-central/discipline', rbac: ['task_management', 'qc_records', 'qc_monthly'] },
      { label: 'Project Completion', path: '/tutor-central/project-completion', rbac: ['task_management', 'qc_records', 'qc_monthly'] },
      { label: 'Retention Rate', path: '/tutor-central/retention-rate', rbac: ['task_management', 'qc_records', 'qc_monthly'] },
    ],
  },
  { key: 'tasks', label: 'Task Management', icon: ClipboardList, path: '/tasks', rbac: 'task_management' },
  {
    key: 'feedback',
    label: 'Feedback',
    icon: MessageSquare,
    rbac: ['weekly_feedback', 'student_feedback'],
    children: [
      { label: 'Monthly Feedback', path: '/weekly-feedback', rbac: 'weekly_feedback' },
      { label: 'Student Feedback', path: '/student-feedback', rbac: 'student_feedback' },
    ],
  },
  {
    key: 'qc',
    label: 'QC Tutor',
    icon: CheckSquare,
    children: [
      { label: 'QC Records', path: '/admin/qc-tutor', rbac: 'qc_records' },
      { label: 'Monthly Evaluation', path: '/admin/qc-monthly', rbac: 'qc_monthly' },
      { label: 'QC Submissions', path: '/qc/submissions' },
      { label: 'Daily Feedback Submission', path: '/qc/daily-feedback' },
      { label: 'My QC Results', path: '/my-qc', rbac: 'my_qc' },
    ],
  },
  {
    key: 'my-metric',
    label: 'My Metric',
    icon: TrendingUp,
    path: '/my-metric',
    roles: ['Tutor', 'Team Leader'],
  },
  {
    key: 'useful-links',
    label: 'Useful Links',
    icon: ExternalLink,
    href: 'https://algo-my.netlify.app/',
    external: true,
    roles: ['Tutor', 'Team Leader'],
  },
  {
    key: 'faq',
    label: 'FAQ',
    icon: HelpCircle,
    path: '/faq',
    roles: ['Tutor', 'Team Leader'],
  },
  {
    key: 'master-users',
    label: 'Master & Users',
    icon: BookOpen,
    rbac: ['admin_crud', 'category_courses', 'category_qc', 'category_module', 'pdf_settings'],
    children: [
      { label: 'User List', path: '/admin/users', rbac: 'admin_crud' },
      { label: 'Courses', path: '/categories/courses', rbac: 'category_courses' },
      { label: 'QC Aspects', path: '/categories/qc-aspects', rbac: 'category_qc' },
      { label: 'Module', path: '/categories/module', rbac: 'category_module' },
      { label: 'Student Performance', path: '/categories/student-performance', rbac: 'category_module' },
      { label: 'PDF Settings', path: '/categories/pdf-settings', rbac: 'pdf_settings' },
    ],
  },
];

function checkRbac(rbac, hasPermission) {
  if (!rbac) return true;
  const keys = Array.isArray(rbac) ? rbac : [rbac];
  return keys.some((k) => hasPermission(k));
}

function NavItem({ item, collapsed, openKey, onToggle }) {
  const location = useLocation();
  const { hasPermission, currentUser } = useAppAuth();

  if (item.roles && !item.roles.includes(currentUser?.role)) {
    return null;
  }

  if (item.external && item.href) {
    return (
      <a
        href={item.href}
        target="_blank"
        rel="noopener noreferrer"
        className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-sidebar-foreground hover:bg-secondary hover:text-foreground transition-all duration-200"
      >
        <item.icon className="w-4 h-4 flex-shrink-0" />
        {!collapsed && (
          <span className="flex-1 flex items-center justify-between">
            <span>{item.label}</span>
            <ExternalLink className="w-3 h-3 text-muted-foreground" />
          </span>
        )}
      </a>
    );
  }

  if (item.children) {
    const visibleChildren = item.children.filter((c) => checkRbac(c.rbac, hasPermission));
    if (visibleChildren.length === 0) return null;

    const isAnyActive = visibleChildren.some((c) => location.pathname === c.path);
    const isOpen = openKey === item.key || isAnyActive;
    return (
      <div>
        <button
          onClick={() => onToggle(item.key)}
          className={cn(
            'w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200',
            isAnyActive
              ? 'bg-primary/10 text-primary font-semibold'
              : 'text-sidebar-foreground hover:bg-secondary hover:text-foreground'
          )}
        >
          <item.icon className="w-4 h-4 flex-shrink-0" />
          {!collapsed && <span className="flex-1 text-left">{item.label}</span>}
          {!collapsed && (isOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />)}
        </button>
        {isOpen && !collapsed && (
          <div className="ml-7 mt-1 space-y-1">
            {visibleChildren.map((child) => (
              <Link
                key={child.path}
                to={child.path}
                className={cn(
                  'block px-3 py-2 rounded-lg text-sm transition-all duration-200',
                  location.pathname === child.path
                    ? 'bg-primary/10 text-primary font-semibold'
                    : 'text-sidebar-foreground hover:bg-secondary hover:text-foreground'
                )}
              >
                {child.label}
              </Link>
            ))}
          </div>
        )}
      </div>
    );
  }

  if (!checkRbac(item.rbac, hasPermission)) return null;

  const isActive = location.pathname === item.path;
  return (
    <Link
      to={item.path}
      className={cn(
        'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all duration-200',
        isActive
          ? 'bg-primary/10 text-primary font-semibold'
          : 'text-sidebar-foreground hover:bg-secondary hover:text-foreground'
      )}
    >
      <item.icon className="w-4 h-4 flex-shrink-0" />
      {!collapsed && <span>{item.label}</span>}
    </Link>
  );
}

export default function Layout() {
  const { currentUser, logout } = useAppAuth();
  const navigate = useNavigate();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleLogout = () => {
    logout();
    navigate('/login');
  };

  const [openNavKey, setOpenNavKey] = useState(null);
  const handleNavToggle = (key) => setOpenNavKey((prev) => (prev === key ? null : key));

  const SidebarContent = () => (
    <div className="flex flex-col h-full bg-white">
      <div className="flex items-center gap-3 px-4 py-5 border-b border-border">
        <img
          src="https://lh3.googleusercontent.com/d/1oZOXv5EMDbbZRXl6MuDcUVwkRAz0AvJM"
          alt="Algonova"
          className="w-9 h-9 rounded-lg object-contain flex-shrink-0"
        />
        {!collapsed && (
          <div>
            <div className="font-bold text-foreground text-sm">Algonova Malaysia</div>
            <div className="text-xs text-muted-foreground">Management System</div>
          </div>
        )}
      </div>

      <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto">
        {navItems.map((item) => (
          <NavItem
            key={item.key}
            item={item}
            collapsed={collapsed}
            openKey={openNavKey}
            onToggle={handleNavToggle}
          />
        ))}
      </nav>

      <div className="px-3 pb-4 space-y-1 border-t border-border pt-4">
        <Link
          to="/profile"
          className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-sidebar-foreground hover:bg-secondary hover:text-foreground transition-all"
        >
          <User className="w-4 h-4 flex-shrink-0" />
          {!collapsed && <span>My Profile</span>}
        </Link>
        <button
          onClick={handleLogout}
          className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium text-destructive hover:bg-destructive/10 transition-all"
        >
          <LogOut className="w-4 h-4 flex-shrink-0" />
          {!collapsed && <span>Logout</span>}
        </button>
      </div>

      {!collapsed && currentUser && (
        <div className="px-4 pb-4">
          <div className="bg-secondary/70 border border-border rounded-xl p-3 flex items-center gap-3">
            {currentUser.photo_url ? (
              <img src={currentUser.photo_url} className="w-8 h-8 rounded-full object-cover" alt="" />
            ) : (
              <div className="w-8 h-8 rounded-full bg-primary/15 flex items-center justify-center text-primary font-semibold text-sm">
                {currentUser.full_name?.charAt(0) || 'U'}
              </div>
            )}
            <div className="min-w-0">
              <div className="text-sm font-medium text-foreground truncate">{currentUser.full_name}</div>
              <div className="text-xs text-muted-foreground truncate">{currentUser.role}</div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  return (
    <div className="flex h-screen bg-background overflow-hidden">
      <aside
        className={cn(
          'hidden md:flex flex-col bg-white border-r border-border transition-all duration-300 flex-shrink-0',
          collapsed ? 'w-16' : 'w-64'
        )}
      >
        <SidebarContent />
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div className="absolute inset-0 bg-black/40" onClick={() => setMobileOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-64 bg-white border-r border-border">
            <SidebarContent />
          </aside>
        </div>
      )}

      <div className="flex-1 flex flex-col overflow-hidden">
        <header className="bg-white border-b border-border px-4 py-3 flex items-center gap-3">
          <button
            onClick={() => setCollapsed((c) => !c)}
            className="hidden md:flex items-center justify-center w-8 h-8 rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground transition-all"
          >
            <Menu className="w-4 h-4" />
          </button>
          <button
            onClick={() => setMobileOpen(true)}
            className="md:hidden flex items-center justify-center w-8 h-8 rounded-lg hover:bg-secondary"
          >
            <Menu className="w-4 h-4" />
          </button>
          {/* NotificationBell sementara dinonaktifkan untuk menghemat kuota Egress Supabase */}
        </header>

        <main className="flex-1 overflow-y-auto p-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}