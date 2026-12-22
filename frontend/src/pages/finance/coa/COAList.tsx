import { useState, useMemo } from 'react';
import { BreadcrumbHeader, FilterToolbar } from '@/components/shared';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  FileText,
  Loader2,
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
        return <Wallet className="w-4 h-4 text-green-600 dark:text-green-400" />;
      case 'LIABILITY':
        return <TrendingDown className="w-4 h-4 text-red-600 dark:text-red-400" />;
      case 'EQUITY':
        return <Target className="w-4 h-4 text-blue-600 dark:text-blue-400" />;
      case 'REVENUE':
        return <TrendingUp className="w-4 h-4 text-green-500 dark:text-green-400" />;
      case 'EXPENSE':
        return <TrendingDown className="w-4 h-4 text-orange-600 dark:text-orange-400" />;
      default:
        return <DollarSign className="w-4 h-4 text-gray-600 dark:text-gray-400" />;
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

  const renderAccountTree = (nodes: ChartOfAccount[], level: number = 0) => {
    return nodes.map((account) => {
      const hasChildren = account.children && account.children.length > 0;
      const isExpanded =
        expandedAccounts.has(account.id) || autoExpandedAccounts.has(account.id);
      const indent = level * 24;

      return (
        <div key={account.id}>
          <div
            className={`flex items-center gap-3 px-4 py-3 hover:bg-gray-50 border-b border-gray-100 transition-colors ${
              account.isHeader ? 'bg-gray-50 dark:bg-gray-950 font-semibold' : ''
            }`}
            style={{ paddingLeft: `${16 + indent}px` }}
          >
            {hasChildren ? (
              <button
                onClick={() => toggleAccount(account.id)}
                className="p-1 hover:bg-gray-200 dark:hover:bg-gray-700 rounded transition-colors"
              >
                {isExpanded ? (
                  <ChevronDown className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                ) : (
                  <ChevronRight className="w-4 h-4 text-gray-600 dark:text-gray-400" />
                )}
              </button>
            ) : (
              <div className="w-6" />
            )}

            <div className="flex items-center gap-2 flex-1">
              {getAccountTypeIcon(account.accountType)}
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-sm text-gray-600 dark:text-gray-400">{account.code}</span>
                  <Link
                    to={`/finance/coa/${account.id}`}
                    className="font-medium text-gray-900 dark:text-gray-100 hover:text-primary-600 dark:hover:text-primary-400 hover:underline"
                  >
                    {account.name}
                  </Link>
                  {account.isHeader && (
                    <span className="text-xs px-2 py-0.5 bg-gray-200 dark:bg-gray-700 text-gray-700 dark:text-gray-300 rounded">
                      Header
                    </span>
                  )}
                </div>
                {account.description && (
                  <div className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{account.description}</div>
                )}
              </div>
              <span
                className={`text-xs px-2 py-1 rounded border font-medium ${getAccountTypeColor(
                  account.accountType,
                )}`}
              >
                {account.accountType}
              </span>
              {account.accountSubType && (
                <Badge
                  variant="outline"
                  className="text-[10px] font-medium text-muted-foreground"
                  title="Tipe Akun"
                >
                  {formatSubType(account.accountSubType)}
                </Badge>
              )}
              <Link
                to={`/finance/coa/${account.id}`}
                className="p-2 text-gray-600 dark:text-gray-400 hover:bg-primary-50 dark:hover:bg-primary-950 hover:text-primary-600 dark:hover:text-primary-400 rounded transition-colors"
              >
                <Eye className="w-4 h-4" />
              </Link>
            </div>
          </div>
          {hasChildren && isExpanded && (
            <div>{renderAccountTree(account.children || [], level + 1)}</div>
          )}
        </div>
      );
    });
  };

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
      <div className="grid grid-cols-1 md:grid-cols-5 gap-3">
        <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-4">
          <div className="flex items-center gap-2 mb-2">
            <FileText className="w-5 h-5 text-primary-600 dark:text-primary-400" />
            <span className="text-sm font-medium text-gray-600 dark:text-gray-400">Total Accounts</span>
          </div>
          <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">
            {isLoading ? '-' : accounts?.length || 0}
          </p>
        </div>
        {['ASSET', 'LIABILITY', 'EQUITY', 'REVENUE', 'EXPENSE'].map((type) => (
          <div key={type} className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 p-4">
            <div className="flex items-center gap-2 mb-2">
              {getAccountTypeIcon(type)}
              <span className="text-sm font-medium text-gray-600 dark:text-gray-400">{type}</span>
            </div>
            <p className="text-2xl font-bold text-gray-900 dark:text-gray-100">
              {isLoading ? '-' : accountTypeCounts[type] || 0}
            </p>
          </div>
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
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-md border border-gray-100 dark:border-gray-800 overflow-hidden">
        {isLoading ? (
          <div className="px-4 py-16 text-center">
            <div className="flex flex-col items-center gap-4">
              <Loader2 className="w-16 h-16 text-primary-600 dark:text-primary-400 animate-spin" />
              <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">Memuat Chart of Accounts...</p>
            </div>
          </div>
        ) : error ? (
          <div className="px-4 py-16 text-center">
            <div className="flex flex-col items-center gap-4">
              <FileText className="w-16 h-16 text-gray-400 dark:text-gray-500" />
              <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">
                {(error as Error).message || 'Terjadi kesalahan'}
              </p>
            </div>
          </div>
        ) : filteredTree.length === 0 ? (
          <div className="px-4 py-16 text-center">
            <div className="flex flex-col items-center gap-4">
              <FileText className="w-16 h-16 text-gray-400 dark:text-gray-500" />
              <p className="text-gray-600 dark:text-gray-400 font-semibold text-lg">
                {accounts?.length === 0
                  ? 'Chart of Accounts belum memiliki data.'
                  : 'Tidak ada akun ditemukan'}
              </p>
            </div>
          </div>
        ) : (
          <div className="divide-y divide-gray-100 dark:divide-gray-800">
            <div className="bg-gradient-to-r from-gray-50 dark:from-gray-900 via-gray-50 dark:via-gray-900 to-gray-100 dark:to-gray-800 px-4 py-3 border-b border-gray-200 dark:border-gray-700">
              <div className="grid grid-cols-12 gap-4 text-xs font-bold text-gray-700 dark:text-gray-300 uppercase">
                <div className="col-span-1">Expand</div>
                <div className="col-span-7">Account</div>
                <div className="col-span-2">Type</div>
                <div className="col-span-2 text-right">Actions</div>
              </div>
            </div>
            {renderAccountTree(filteredTree)}
          </div>
        )}
      </div>
    </div>
  );
}

