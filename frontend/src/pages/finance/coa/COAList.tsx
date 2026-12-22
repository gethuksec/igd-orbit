import { useState, useMemo } from 'react';
import {
  BreadcrumbHeader,
  DataTable,
  FilterToolbar,
  StatCard,
  type Column,
} from '@/components/shared';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  FileText,
  ChevronDown,
  ChevronRight,
  Eye,
  DollarSign,
  TrendingUp,
  TrendingDown,
  Wallet,
  Target,
  SlidersHorizontal,
} from 'lucide-react';
import { financeService, type ChartOfAccount } from '../../../services/finance.service';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

type FlatAccount = ChartOfAccount & {
  level: number;
  hasChildren: boolean;
  isExpanded: boolean;
};

function formatSubType(value: string): string {
  return value.replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export default function COAList() {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedType, setSelectedType] = useState<string>('all');
  const [expandedAccounts, setExpandedAccounts] = useState<Set<string>>(new Set());

  const { data: accounts, isLoading, error } = useQuery({
    queryKey: ['chart-of-accounts'],
    queryFn: () => financeService.getChartOfAccounts(),
  });

  // Build tree structure
  const accountTree = useMemo(() => {
    if (!accounts) return [];

    // Find root accounts (no parent)
    const roots = accounts.filter((acc) => !acc.parentId);

    // Build tree recursively
    const buildTree = (parentId: string | null): ChartOfAccount[] => {
      return accounts
        .filter((acc) => acc.parentId === parentId)
        .map((acc) => ({
          ...acc,
          children: buildTree(acc.id),
        }));
    };

    return roots.map((root) => ({
      ...root,
      children: buildTree(root.id),
    }));
  }, [accounts]);

  // Filter accounts
  const filteredTree = useMemo(() => {
    if (!accountTree.length) return [];

    const filterTree = (nodes: ChartOfAccount[]): ChartOfAccount[] => {
      return nodes
        .filter((node) => {
          const matchesSearch =
            !searchTerm ||
            node.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
            node.name.toLowerCase().includes(searchTerm.toLowerCase());
          const matchesType = selectedType === 'all' || node.accountType === selectedType;
          return matchesSearch && matchesType;
        })
        .map((node) => ({
          ...node,
          children: node.children ? filterTree(node.children) : [],
        }))
        .filter((node) => {
          // Include parent if it matches or has matching children
          const hasMatchingChildren = node.children && node.children.length > 0;
          const matchesSearch =
            !searchTerm ||
            node.code.toLowerCase().includes(searchTerm.toLowerCase()) ||
            node.name.toLowerCase().includes(searchTerm.toLowerCase());
          const matchesType = selectedType === 'all' || node.accountType === selectedType;
          return matchesSearch && matchesType || hasMatchingChildren;
        });
    };

    return filterTree(accountTree);
  }, [accountTree, searchTerm, selectedType]);

  // Auto-expand branches matching the search term so matches are visible.
  const autoExpandedAccounts = useMemo(() => {
    const term = searchTerm.trim().toLowerCase();
    const expanded = new Set<string>();
    if (!term || !accountTree.length) return expanded;

    const walk = (nodes: ChartOfAccount[]): boolean => {
      let anyMatch = false;
      for (const node of nodes) {
        const selfMatch =
          node.code.toLowerCase().includes(term) || node.name.toLowerCase().includes(term);
        const childMatch = node.children?.length ? walk(node.children) : false;
        if (
          (selfMatch || childMatch) &&
          node.children &&
          node.children.length > 0
        ) {
          expanded.add(node.id);
        }
        if (selfMatch || childMatch) anyMatch = true;
      }
      return anyMatch;
    };

    walk(accountTree);
    return expanded;
  }, [accountTree, searchTerm]);

  // Flatten only visible tree rows, preserving hierarchy via indentation.
  const visibleRows = useMemo(() => {
    const rows: FlatAccount[] = [];
    const walk = (nodes: ChartOfAccount[], level: number) => {
      for (const node of nodes) {
        const hasChildren = Boolean(node.children && node.children.length > 0);
        const isExpanded =
          expandedAccounts.has(node.id) || autoExpandedAccounts.has(node.id);
        rows.push({ ...node, level, hasChildren, isExpanded });
        if (hasChildren && isExpanded) {
          walk(node.children || [], level + 1);
        }
      }
    };
    walk(filteredTree, 0);
    return rows;
  }, [filteredTree, expandedAccounts, autoExpandedAccounts]);

  const toggleAccount = (accountId: string) => {
    const newExpanded = new Set(expandedAccounts);
    if (newExpanded.has(accountId)) {
      newExpanded.delete(accountId);
    } else {
      newExpanded.add(accountId);
    }
    setExpandedAccounts(newExpanded);
  };

  const getAccountTypeIcon = (type: string) => {
    switch (type) {
      case 'ASSET':
        return <Wallet className="w-5 h-5" />;
      case 'LIABILITY':
        return <TrendingDown className="w-5 h-5" />;
      case 'EQUITY':
        return <Target className="w-5 h-5" />;
      case 'REVENUE':
        return <TrendingUp className="w-5 h-5" />;
      case 'EXPENSE':
        return <TrendingDown className="w-5 h-5" />;
      default:
        return <DollarSign className="w-5 h-5" />;
    }
  };

  const getAccountTypeColor = (type: string) => {
    switch (type) {
      case 'ASSET':
        return 'bg-green-100 dark:bg-green-950 text-green-800 dark:text-green-200 border-green-200 dark:border-green-800';
      case 'LIABILITY':
        return 'bg-red-100 dark:bg-red-950 text-red-800 dark:text-red-200 border-red-200 dark:border-red-800';
      case 'EQUITY':
        return 'bg-blue-100 dark:bg-blue-950 text-blue-800 dark:text-blue-200 border-blue-200 dark:border-blue-800';
      case 'REVENUE':
        return 'bg-green-50 dark:bg-green-950 text-green-700 dark:text-green-300 border-green-300 dark:border-green-700';
      case 'EXPENSE':
        return 'bg-orange-100 dark:bg-orange-950 text-orange-800 dark:text-orange-200 border-orange-200 dark:border-orange-800';
      default:
        return 'bg-gray-100 dark:bg-gray-800 text-gray-800 dark:text-gray-200 border-gray-200 dark:border-gray-700';
    }
  };

  const columns: Column<FlatAccount>[] = [
    {
      key: 'account',
      header: 'Akun',
      stickyLeft: true,
      frozenWidth: 320,
      cell: (account) => (
        <div
          className="flex items-start gap-2"
          style={{ paddingLeft: `${account.level * 20}px` }}
        >
          {account.hasChildren ? (
            <button
              type="button"
              onClick={() => toggleAccount(account.id)}
              aria-label={
                account.isExpanded
                  ? `Tutup sub akun ${account.name}`
                  : `Buka sub akun ${account.name}`
              }
              className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {account.isExpanded ? (
                <ChevronDown className="h-4 w-4" />
              ) : (
                <ChevronRight className="h-4 w-4" />
              )}
            </button>
          ) : (
            <span className="h-6 w-6 shrink-0" />
          )}
          <span className="mt-0.5 shrink-0 text-muted-foreground">
            {getAccountTypeIcon(account.accountType)}
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-sm tabular-nums text-muted-foreground">
                {account.code}
              </span>
              <Link
                to={`/finance/coa/${account.id}`}
                className="font-medium text-foreground hover:text-primary hover:underline"
              >
                {account.name}
              </Link>
              {account.isHeader && (
                <Badge variant="outline" className="text-[10px] font-medium text-muted-foreground">
                  Header
                </Badge>
              )}
            </div>
            {account.description && (
              <div className="mt-0.5 text-xs text-muted-foreground">{account.description}</div>
            )}
          </div>
        </div>
      ),
    },
    {
      key: 'accountType',
      header: 'Tipe',
      cell: (account) => (
        <Badge
          variant="outline"
          className={`font-medium ${getAccountTypeColor(account.accountType)}`}
        >
          {account.accountType}
        </Badge>
      ),
    },
    {
      key: 'accountSubType',
      header: 'Sub Tipe',
      cell: (account) =>
        account.accountSubType ? (
          <Badge
            variant="outline"
            className="text-[10px] font-medium text-muted-foreground"
            title="Tipe Akun"
          >
            {formatSubType(account.accountSubType)}
          </Badge>
        ) : (
          <span className="text-xs text-muted-foreground">-</span>
        ),
    },
  ];

  const renderActions = (account: FlatAccount) => (
    <Link
      to={`/finance/coa/${account.id}`}
      title="Lihat Detail"
      aria-label={`Lihat ${account.name}`}
      className="inline-flex h-8 w-8 items-center justify-center rounded-lg border text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
    >
      <Eye className="h-4 w-4" />
    </Link>
  );

  const accountTypeCounts = useMemo(() => {
    if (!accounts) return {};
    const counts: Record<string, number> = {};
    accounts.forEach((acc) => {
      counts[acc.accountType] = (counts[acc.accountType] || 0) + 1;
    });
    return counts;
  }, [accounts]);

  return (
    <div className="w-full space-y-3">
      {/* Page Header */}
      <BreadcrumbHeader title="Chart of Accounts" subtitle="Daftar akun akuntansi">
        <Button variant="outline" size="sm" asChild>
          <Link to="/finance/coa/mappings">
            <SlidersHorizontal className="w-4 h-4" />
            <span>Mapping CoA</span>
          </Link>
        </Button>
      </BreadcrumbHeader>

      {/* Stats Cards */}
      <div className="grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-6">
        <StatCard
          icon={<FileText className="h-5 w-5" />}
          label="Total Accounts"
          value={isLoading ? '-' : accounts?.length || 0}
        />
        {['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].map((type) => (
          <StatCard
            key={type}
            icon={getAccountTypeIcon(type)}
            label={type}
            value={isLoading ? '-' : accountTypeCounts[type] || 0}
          />
        ))}
      </div>

      {/* Toolbar: search inline + filter popup (IGDERP-110) */}
      <FilterToolbar
        searchValue={searchTerm}
        onSearchChange={setSearchTerm}
        searchPlaceholder="Cari kode atau nama akun..."
        fields={[
          {
            key: 'type',
            label: 'Tipe',
            type: 'select',
            options: [
              { value: 'ASSET', label: 'Asset' },
              { value: 'LIABILITY', label: 'Liability' },
              { value: 'EQUITY', label: 'Equity' },
              { value: 'REVENUE', label: 'Revenue' },
              { value: 'EXPENSE', label: 'Expense' },
            ],
          },
        ]}
        values={{
          type: selectedType === 'all' ? '' : selectedType,
        }}
        onFieldChange={(key, v) => {
          if (key === 'type') {
            setSelectedType(v || 'all');
          }
        }}
        onReset={() => {
          setSelectedType('all');
        }}
      />

      {/* Accounts Tree */}
      {error ? (
        <div className="rounded-md border border-border bg-card px-4 py-16 text-center">
          <div className="flex flex-col items-center gap-4">
            <FileText className="h-16 w-16 text-muted-foreground" />
            <p className="text-lg font-medium text-muted-foreground">
              {(error as Error).message || 'Terjadi kesalahan'}
            </p>
          </div>
        </div>
      ) : (
        <DataTable<FlatAccount>
          actionsPosition="left"
          actionsWidth={64}
          scrollHeightClass="max-h-[68vh]"
          columns={columns}
          data={visibleRows}
          keyExtractor={(account) => account.id}
          isLoading={isLoading}
          emptyMessage={
            accounts?.length === 0
              ? 'Chart of Accounts belum memiliki data.'
              : 'Tidak ada akun ditemukan'
          }
          emptyIcon={<FileText className="h-16 w-16 text-muted-foreground" />}
          actions={renderActions}
          rowProps={(account) =>
            account.isHeader ? { className: 'bg-muted/40 font-semibold' } : null
          }
        />
      )}
    </div>
  );
}

