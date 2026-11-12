import { Alert, Paper, Stack, Tabs, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { api, type User } from '../api';
import { AuditTab } from './AuditTab';
import { DayTab } from './DayTab';
import { ReportsTab } from './ReportsTab';
import { RestaurantTab } from './RestaurantTab';
import { StaffTab } from './StaffTab';
import { TablesTab } from './TablesTab';
import { WhatsAppTab } from './WhatsAppTab';

function DevMailTab() {
  const mail = useQuery({ queryKey: ['admin', 'dev-mail'], queryFn: async () => (await api.devMail()).mail, refetchInterval: 5000 });
  return (
    <Stack maw={720}>
      <Alert color="blue" variant="light">
        Development mode: emails (such as password reset links) are shown here instead of being sent. A real email sender is set up in
        Phase 7.
      </Alert>
      {mail.data?.length === 0 && <Text c="dimmed">No emails yet.</Text>}
      {mail.data?.map((m) => (
        <Paper key={m.id} withBorder p="sm">
          <Text size="xs" c="dimmed">
            To {m.to} · {new Date(m.createdAt).toLocaleString('en-IN')}
          </Text>
          <Text fw={600}>{m.subject}</Text>
          <Text size="sm" style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>
            {m.body}
          </Text>
        </Paper>
      ))}
    </Stack>
  );
}

/** Admin-only area (Q47). The server enforces admin access on every action. */
export function AdminScreen({ user }: { user: User }) {
  // The Dev email page only exists while emails are kept on the server (MAIL_MODE=dev), not with real email.
  const conn = useQuery({ queryKey: ['admin', 'connections'], queryFn: api.connections });
  const devMail = conn.data?.mail === 'dev';
  return (
    <Tabs defaultValue="restaurant" keepMounted={false}>
      <Tabs.List mb="md">
        <Tabs.Tab value="restaurant">Restaurant</Tabs.Tab>
        <Tabs.Tab value="staff">Staff</Tabs.Tab>
        <Tabs.Tab value="tables">Tables</Tabs.Tab>
        <Tabs.Tab value="day">End of day</Tabs.Tab>
        <Tabs.Tab value="reports">Reports</Tabs.Tab>
        <Tabs.Tab value="whatsapp">WhatsApp</Tabs.Tab>
        <Tabs.Tab value="audit">Audit log</Tabs.Tab>
        {devMail && <Tabs.Tab value="mail">Dev email</Tabs.Tab>}
      </Tabs.List>
      <Tabs.Panel value="restaurant">
        <RestaurantTab />
      </Tabs.Panel>
      <Tabs.Panel value="staff">
        <StaffTab me={user} />
      </Tabs.Panel>
      <Tabs.Panel value="tables">
        <TablesTab />
      </Tabs.Panel>
      <Tabs.Panel value="day">
        <DayTab />
      </Tabs.Panel>
      <Tabs.Panel value="whatsapp">
        <WhatsAppTab />
      </Tabs.Panel>
      <Tabs.Panel value="reports">
        <ReportsTab />
      </Tabs.Panel>
      <Tabs.Panel value="audit">
        <AuditTab />
      </Tabs.Panel>
      {devMail && (
        <Tabs.Panel value="mail">
          <DevMailTab />
        </Tabs.Panel>
      )}
    </Tabs>
  );
}
