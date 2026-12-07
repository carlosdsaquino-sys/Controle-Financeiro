import { Settings } from 'lucide-react';
import EmptyState from '@/components/ui/EmptyState';
import PageHeader from '@/components/ui/PageHeader';

interface PlaceholderPageProps {
  title: string;
  description: string;
}

export default function PlaceholderPage({ title, description }: PlaceholderPageProps) {
  return (
    <div>
      <PageHeader title={title} description={description} icon={Settings} accent="blue" eyebrow="Sistema" />
      <div className="card mt-6">
        <EmptyState
          icon={Settings}
          title="Em construção"
          description="Esta área estará disponível nas próximas etapas do sistema."
          accent="blue"
        />
      </div>
    </div>
  );
}
