import React, { useState } from 'react';
import { StyleSheet, Text, View, FlatList, TextInput, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { Target, Plus, Trash2, LogOut } from 'lucide-react-native';
import { useAuth } from '../_layout';

interface Goal {
  id: string;
  title: string;
  target_roles: string[];
  target_companies: string[];
  skills_to_build: string[];
  is_active: boolean;
}

export default function GoalsScreen() {
  const queryClient = useQueryClient();
  const { logout } = useAuth();
  
  // Local Form state
  const [showAddForm, setShowAddForm] = useState(false);
  const [title, setTitle] = useState('');
  const [rolesInput, setRolesInput] = useState('');
  const [companiesInput, setCompaniesInput] = useState('');
  const [skillsInput, setSkillsInput] = useState('');

  // Fetch Goals
  const { data: goals, isLoading } = useQuery<Goal[]>({
    queryKey: ['goals'],
    queryFn: async () => {
      const response = await axios.get('/api/goals');
      return response.data;
    },
  });

  // Create Goal Mutation
  const createGoalMutation = useMutation({
    mutationFn: async (newGoal: any) => {
      const response = await axios.post('/api/goals', newGoal);
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['goals'] });
      setTitle('');
      setRolesInput('');
      setCompaniesInput('');
      setSkillsInput('');
      setShowAddForm(false);
    },
    onError: (err) => {
      Alert.alert('Error', 'Failed to create goal.');
    }
  });

  // Delete Goal Mutation
  const deleteGoalMutation = useMutation({
    mutationFn: async (id: string) => {
      await axios.delete(`/api/goals/${id}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['goals'] });
    },
    onError: () => {
      Alert.alert('Error', 'Failed to delete goal.');
    }
  });

  const handleAddGoal = () => {
    if (!title.strip()) {
      Alert.alert('Validation error', 'Please enter a goal title');
      return;
    }
    
    const roles = rolesInput.split(',').map(r => r.strip()).filter(Boolean);
    const companies = companiesInput.split(',').map(c => c.strip()).filter(Boolean);
    const skills = skillsInput.split(',').map(s => s.strip()).filter(Boolean);

    createGoalMutation.mutate({
      title,
      target_roles: roles,
      target_companies: companies,
      skills_to_build: skills
    });
  };

  const renderGoalCard = ({ item }: { item: Goal }) => (
    <View style={styles.card}>
      <View style={styles.cardHeader}>
        <View style={styles.cardTitleContainer}>
          <Target color="#BFFF00" size={20} style={styles.cardIcon} />
          <Text style={styles.cardTitle}>{item.title}</Text>
        </View>
        <TouchableOpacity 
          onPress={() => deleteGoalMutation.mutate(item.id)}
          style={styles.deleteBtn}
        >
          <Trash2 color="#8E8E93" size={18} />
        </TouchableOpacity>
      </View>

      {item.target_roles.length > 0 && (
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Roles:</Text>
          <Text style={styles.metaText}>{item.target_roles.join(' • ')}</Text>
        </View>
      )}

      {item.target_companies.length > 0 && (
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Target Companies:</Text>
          <Text style={styles.metaText}>{item.target_companies.join(' • ')}</Text>
        </View>
      )}

      {item.skills_to_build.length > 0 && (
        <View style={styles.metaRow}>
          <Text style={styles.metaLabel}>Skills Focus:</Text>
          <Text style={styles.metaText}>{item.skills_to_build.join(' • ')}</Text>
        </View>
      )}
    </View>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Career Strategy</Text>
        <TouchableOpacity onPress={logout} style={styles.logoutBtn}>
          <LogOut color="#FF453A" size={18} />
        </TouchableOpacity>
      </View>

      {showAddForm ? (
        <View style={styles.formContainer}>
          <Text style={styles.formTitle}>Define Career Goal</Text>
          
          <TextInput
            style={styles.input}
            placeholder="e.g. Staff Engineer at a fintech"
            placeholderTextColor="#8E8E93"
            value={title}
            onChangeText={setTitle}
          />
          
          <TextInput
            style={styles.input}
            placeholder="Target Roles (comma separated)"
            placeholderTextColor="#8E8E93"
            value={rolesInput}
            onChangeText={setRolesInput}
          />

          <TextInput
            style={styles.input}
            placeholder="Target Companies (comma separated)"
            placeholderTextColor="#8E8E93"
            value={companiesInput}
            onChangeText={setCompaniesInput}
          />

          <TextInput
            style={styles.input}
            placeholder="Skills to build (comma separated)"
            placeholderTextColor="#8E8E93"
            value={skillsInput}
            onChangeText={setSkillsInput}
          />

          <View style={styles.formActions}>
            <TouchableOpacity 
              style={[styles.formBtn, styles.cancelBtn]} 
              onPress={() => setShowAddForm(false)}
            >
              <Text style={styles.cancelBtnText}>Cancel</Text>
            </TouchableOpacity>
            
            <TouchableOpacity 
              style={[styles.formBtn, styles.submitBtn]} 
              onPress={handleAddGoal}
              disabled={createGoalMutation.isPending}
            >
              {createGoalMutation.isPending ? (
                <ActivityIndicator color="#0D0D0E" />
              ) : (
                <Text style={styles.submitBtnText}>Save Goal</Text>
              )}
            </TouchableOpacity>
          </View>
        </View>
      ) : (
        <TouchableOpacity style={styles.addButton} onPress={() => setShowAddForm(true)}>
          <Plus color="#0D0D0E" size={20} />
          <Text style={styles.addButtonText}>Add Career Goal</Text>
        </TouchableOpacity>
      )}

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator color="#BFFF00" size="large" />
        </View>
      ) : (
        <FlatList
          data={goals}
          renderItem={renderGoalCard}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContainer}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No goals defined yet. Create a goal to align insights from your interviews.</Text>
            </View>
          }
        />
      )}
    </View>
  );
}

// Add polyfill helper for String.prototype.strip if not available
if (!String.prototype.strip) {
  String.prototype.strip = function() {
    return this.trim();
  };
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0D0D0E',
    padding: 20,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  headerTitle: {
    fontSize: 24,
    fontWeight: '800',
    color: '#F1F1F3',
  },
  logoutBtn: {
    padding: 8,
  },
  addButton: {
    backgroundColor: '#BFFF00',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 14,
    borderRadius: 8,
    marginBottom: 20,
  },
  addButtonText: {
    color: '#0D0D0E',
    fontSize: 16,
    fontWeight: '700',
    marginLeft: 8,
  },
  formContainer: {
    backgroundColor: '#161618',
    borderColor: '#2C2C2E',
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
    marginBottom: 20,
  },
  formTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#F1F1F3',
    marginBottom: 12,
  },
  input: {
    backgroundColor: '#0D0D0E',
    borderColor: '#2C2C2E',
    borderWidth: 1,
    borderRadius: 6,
    padding: 12,
    color: '#F1F1F3',
    marginBottom: 12,
  },
  formActions: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  formBtn: {
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 6,
    marginLeft: 10,
  },
  cancelBtn: {
    backgroundColor: 'transparent',
    borderColor: '#2C2C2E',
    borderWidth: 1,
  },
  cancelBtnText: {
    color: '#8E8E93',
  },
  submitBtn: {
    backgroundColor: '#BFFF00',
  },
  submitBtnText: {
    color: '#0D0D0E',
    fontWeight: '700',
  },
  listContainer: {
    paddingBottom: 80,
  },
  card: {
    backgroundColor: '#161618',
    borderColor: '#2C2C2E',
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
    marginBottom: 16,
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  cardTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  cardIcon: {
    marginRight: 10,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#F1F1F3',
    flex: 1,
  },
  deleteBtn: {
    padding: 4,
  },
  metaRow: {
    marginBottom: 8,
  },
  metaLabel: {
    fontSize: 11,
    fontWeight: '600',
    color: '#8E8E93',
    textTransform: 'uppercase',
    marginBottom: 2,
    letterSpacing: 0.5,
  },
  metaText: {
    color: '#F1F1F3',
    fontSize: 14,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContainer: {
    padding: 40,
    alignItems: 'center',
  },
  emptyText: {
    color: '#8E8E93',
    textAlign: 'center',
    fontSize: 15,
    lineHeight: 22,
  },
});
