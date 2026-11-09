import { Badge, Button, Group, Modal, PasswordInput, Select, Stack, Table, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { api, type StaffMember, type User } from '../api';
import { confirmAction, useRun } from '../floor/actions';

function AddStaffModal({ opened, onClose }: { opened: boolean; onClose: () => void }) {
  const run = useRun();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<'STAFF' | 'ADMIN'>('STAFF');
  const [password, setPassword] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const ok = await run(() => api.createStaff({ name, email, role, temporaryPassword: password }), `${name} added`);
    if (ok) {
      setName('');
      setEmail('');
      setPassword('');
      onClose();
    }
  };
  return (
    <Modal opened={opened} onClose={onClose} title="Add a staff member">
      <form onSubmit={submit}>
        <Stack>
          <TextInput label="Name" required value={name} onChange={(e) => setName(e.currentTarget.value)} data-autofocus />
          <TextInput label="Email (used to sign in)" type="email" required value={email} onChange={(e) => setEmail(e.currentTarget.value)} />
          <Select
            label="Role"
            data={[
              { value: 'STAFF', label: 'Staff — runs the queue and floor' },
              { value: 'ADMIN', label: 'Admin — also staff, settings, reports' },
            ]}
            value={role}
            onChange={(v) => setRole((v as 'STAFF' | 'ADMIN') ?? 'STAFF')}
            allowDeselect={false}
          />
          <PasswordInput
            label="Temporary password"
            description="At least 8 characters. They must change it when they first sign in."
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.currentTarget.value)}
          />
          <Group justify="flex-end">
            <Button type="submit">Add</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

function ResetModal({ member, onClose }: { member: StaffMember | null; onClose: () => void }) {
  const run = useRun();
  const [password, setPassword] = useState('');
  return (
    <Modal opened={!!member} onClose={onClose} title={`Reset password for ${member?.name ?? ''}`}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (member && (await run(() => api.resetStaffPassword(member.id, password), 'Temporary password set'))) {
            setPassword('');
            onClose();
          }
        }}
      >
        <Stack>
          <Text size="sm">They will be signed out everywhere and must choose a new password when they next sign in.</Text>
          <PasswordInput label="Temporary password" required minLength={8} value={password} onChange={(e) => setPassword(e.currentTarget.value)} data-autofocus />
          <Group justify="flex-end">
            <Button type="submit">Set temporary password</Button>
          </Group>
        </Stack>
      </form>
    </Modal>
  );
}

export function StaffTab({ me }: { me: User }) {
  const run = useRun();
  const staff = useQuery({ queryKey: ['admin', 'staff'], queryFn: async () => (await api.staff()).staff });
  const [adding, setAdding] = useState(false);
  const [resetting, setResetting] = useState<StaffMember | null>(null);
  const refresh = () => staff.refetch();

  return (
    <Stack>
      <Group justify="space-between">
        <Text c="dimmed" size="sm">
          Everyone has their own login. Deactivated people are signed out at once and cannot sign in.
        </Text>
        <Button onClick={() => setAdding(true)}>+ Add staff</Button>
      </Group>
      <Table striped highlightOnHover>
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Name</Table.Th>
            <Table.Th>Email</Table.Th>
            <Table.Th>Role</Table.Th>
            <Table.Th>Status</Table.Th>
            <Table.Th />
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {staff.data?.map((m) => (
            <Table.Tr key={m.id} opacity={m.active ? 1 : 0.5}>
              <Table.Td>
                {m.name}
                {m.id === me.id && (
                  <Text span c="dimmed" size="xs">
                    {' '}
                    (you)
                  </Text>
                )}
              </Table.Td>
              <Table.Td>{m.email}</Table.Td>
              <Table.Td>
                <Badge variant="light" color={m.role === 'ADMIN' ? 'grape' : 'gray'}>
                  {m.role === 'ADMIN' ? 'Admin' : 'Staff'}
                </Badge>
              </Table.Td>
              <Table.Td>
                {!m.active ? 'Deactivated' : m.mustChangePassword ? 'Must set password' : 'Active'}
              </Table.Td>
              <Table.Td>
                <Group gap={6} justify="flex-end" wrap="nowrap">
                  <Button
                    size="xs"
                    variant="default"
                    disabled={m.id === me.id}
                    onClick={async () => {
                      const role = m.role === 'ADMIN' ? 'STAFF' : 'ADMIN';
                      if (await run(() => api.updateStaff(m.id, { role }), `${m.name} is now ${role === 'ADMIN' ? 'an admin' : 'staff'}`)) refresh();
                    }}
                  >
                    {m.role === 'ADMIN' ? 'Make staff' : 'Make admin'}
                  </Button>
                  <Button size="xs" variant="default" onClick={() => setResetting(m)}>
                    Reset password
                  </Button>
                  <Button
                    size="xs"
                    color={m.active ? 'red' : 'teal'}
                    variant="light"
                    disabled={m.id === me.id}
                    onClick={async () => {
                      if (m.active && !(await confirmAction(`Deactivate ${m.name}?`, 'They will be signed out now and cannot sign in until reactivated.', 'Deactivate', 'red'))) return;
                      if (await run(() => api.updateStaff(m.id, { active: !m.active }), m.active ? `${m.name} deactivated` : `${m.name} reactivated`)) refresh();
                    }}
                  >
                    {m.active ? 'Deactivate' : 'Reactivate'}
                  </Button>
                </Group>
              </Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <AddStaffModal
        opened={adding}
        onClose={() => {
          setAdding(false);
          refresh();
        }}
      />
      <ResetModal
        member={resetting}
        onClose={() => {
          setResetting(null);
          refresh();
        }}
      />
    </Stack>
  );
}
