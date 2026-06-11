import React, { useState } from 'react';
import { StyleSheet, Text, View, FlatList, TouchableOpacity, ScrollView, Alert, ActivityIndicator } from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { CheckSquare, Square, BrainCircuit, ShieldAlert, Sparkles, AlertCircle, Compass } from 'lucide-react-native';

interface Insight {
  id: string;
  conversation_id: string;
  category: string;
  content: str;
  created_at: string;
}

interface ActionItem {
  id: string;
  conversation_id?: string;
  task: string;
  due_date?: string;
  status: string;
  linked_goal_id?: string;
}

interface Pattern {
  id: string;
  title: string;
  description: string;
  pattern_type: string;
  source_conversations: string[];
}

interface IntelligenceData {
  insights: Insight[];
  action_items: ActionItem[];
  patterns: Pattern[];
}

export default function IntelligenceScreen() {
  const queryClient = useQueryClient();
  const [activeTab, setActiveTab] = useState<'patterns' | 'actions' | 'insights'>('patterns');
  const [insightFilter, setInsightFilter] = useState<string>('all');

  // Fetch all intelligence data
  const { data, isLoading } = useQuery<IntelligenceData>({
    queryKey: ['intelligence'],
    queryFn: async () => {
      const response = await axios.get('/api/intelligence');
      return response.data;
    },
    refetchInterval: 5000, // Sync every 5 seconds
  });

  // Toggle action item status
  const toggleActionMutation = useMutation({
    mutationFn: async ({ id, status }: { id: string; status: string }) => {
      const response = await axios.patch(`/api/action-items/${id}`, { status });
      return response.data;
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['intelligence'] });
    },
    onError: () => {
      Alert.alert('Error', 'Failed to update action item.');
    }
  });

  const handleToggleAction = (item: ActionItem) => {
    const newStatus = item.status === 'completed' ? 'todo' : 'completed';
    toggleActionMutation.mutate({ id: item.id, status: newStatus });
  };

  const renderPatternBadge = (type: string) => {
    switch (type) {
      case 'consensus':
        return <View style={[styles.badge, styles.badgeConsensus]}><Text style={styles.badgeTextConsensus}>Consensus</Text></View>;
      case 'contradiction':
        return <View style={[styles.badge, styles.badgeContradiction]}><Text style={styles.badgeTextContradiction}>Contradiction</Text></View>;
      case 'skill_gap':
        return <View style={[styles.badge, styles.badgeGap]}><Text style={styles.badgeTextGap}>Skill Gap</Text></View>;
      default:
        return <View style={[styles.badge, styles.badgeTrend]}><Text style={styles.badgeTextTrend}>Trend</Text></View>;
    }
  };

  const renderPatternCard = ({ item }: { item: Pattern }) => {
    let icon = <BrainCircuit color="#BFFF00" size={18} />;
    if (item.pattern_type === 'contradiction') icon = <ShieldAlert color="#FF453A" size={18} />;
    if (item.pattern_type === 'skill_gap') icon = <Compass color="#0A84FF" size={18} />;

    return (
      <View style={[styles.card, styles[`card_${item.pattern_type}` as keyof typeof styles] || {}]}>
        <View style={styles.cardHeader}>
          <View style={styles.cardTitleContainer}>
            {icon}
            <Text style={styles.cardTitle}>{item.title}</Text>
          </View>
          {renderPatternBadge(item.pattern_type)}
        </View>
        <Text style={styles.cardDescription}>{item.description}</Text>
        <Text style={styles.sourcesText}>
          Synthesized from {item.source_conversations.length} source interviews
        </Text>
      </View>
    );
  };

  const renderActionRow = ({ item }: { item: ActionItem }) => {
    const isCompleted = item.status === 'completed';
    return (
      <TouchableOpacity 
        style={styles.actionRow} 
        onPress={() => handleToggleAction(item)}
        activeOpacity={0.7}
      >
        <View style={styles.actionCheckContainer}>
          {isCompleted ? (
            <CheckSquare color="#BFFF00" size={20} />
          ) : (
            <Square color="#8E8E93" size={20} />
          )}
          <Text style={[styles.actionText, isCompleted && styles.actionCompletedText]}>
            {item.task}
          </Text>
        </View>
        {item.due_date && (
          <Text style={styles.dueDateText}>
            Due: {new Date(item.due_date).toLocaleDateString()}
          </Text>
        )}
      </TouchableOpacity>
    );
  };

  const renderInsightRow = ({ item }: { item: Insight }) => (
    <View style={styles.insightCard}>
      <View style={styles.insightHeader}>
        <Sparkles color="#BFFF00" size={16} />
        <Text style={styles.insightCategory}>{item.category.replace('_', ' ')}</Text>
      </View>
      <Text style={styles.insightContent}>{item.content}</Text>
    </View>
  );

  const filteredInsights = data?.insights.filter(ins => {
    if (insightFilter === 'all') return true;
    return ins.category === insightFilter;
  }) || [];

  return (
    <View style={styles.container}>
      {/* Segmented Tab bar */}
      <View style={styles.tabBar}>
        <TouchableOpacity 
          style={[styles.tab, activeTab === 'patterns' && styles.activeTab]}
          onPress={() => setActiveTab('patterns')}
        >
          <Text style={[styles.tabText, activeTab === 'patterns' && styles.activeTabText]}>Patterns</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          style={[styles.tab, activeTab === 'actions' && styles.activeTab]}
          onPress={() => setActiveTab('actions')}
        >
          <Text style={[styles.tabText, activeTab === 'actions' && styles.activeTabText]}>Actions</Text>
        </TouchableOpacity>
        <TouchableOpacity 
          style={[styles.tab, activeTab === 'insights' && styles.activeTab]}
          onPress={() => setActiveTab('insights')}
        >
          <Text style={[styles.tabText, activeTab === 'insights' && styles.activeTabText]}>Insights</Text>
        </TouchableOpacity>
      </View>

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator color="#BFFF00" size="large" />
        </View>
      ) : (
        <View style={{ flex: 1 }}>
          {activeTab === 'patterns' && (
            <FlatList
              data={data?.patterns || []}
              renderItem={renderPatternCard}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.listContainer}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <BrainCircuit color="#8E8E93" size={40} style={{marginBottom: 12}} />
                  <Text style={styles.emptyText}>Not enough patterns synthesized yet.</Text>
                  <Text style={styles.emptySubText}>Record at least 2 interviews to trigger cross-conversation pattern matching.</Text>
                </View>
              }
            />
          )}

          {activeTab === 'actions' && (
            <FlatList
              data={data?.action_items || []}
              renderItem={renderActionRow}
              keyExtractor={(item) => item.id}
              contentContainerStyle={styles.listContainer}
              ListEmptyComponent={
                <View style={styles.emptyContainer}>
                  <Text style={styles.emptyText}>No action items defined yet.</Text>
                </View>
              }
            />
          )}

          {activeTab === 'insights' && (
            <View style={{ flex: 1 }}>
              <View style={styles.filtersWrapper}>
                <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filtersScroll}>
                  {['all', 'career_advice', 'company_culture', 'tech_stack', 'interview_tip', 'other'].map((cat) => (
                    <TouchableOpacity
                      key={cat}
                      style={[styles.filterTag, insightFilter === cat && styles.activeFilterTag]}
                      onPress={() => setInsightFilter(cat)}
                    >
                      <Text style={[styles.filterTagText, insightFilter === cat && styles.activeFilterTagText]}>
                        {cat.replace('_', ' ')}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
              <FlatList
                data={filteredInsights}
                renderItem={renderInsightRow}
                keyExtractor={(item) => item.id}
                contentContainerStyle={styles.listContainer}
                ListEmptyComponent={
                  <View style={styles.emptyContainer}>
                    <Text style={styles.emptyText}>No insights match this filter.</Text>
                  </View>
                }
              />
            </View>
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0D0D0E',
    padding: 20,
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: '#161618',
    borderRadius: 8,
    padding: 4,
    marginBottom: 20,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 6,
  },
  activeTab: {
    backgroundColor: '#0D0D0E',
    borderColor: '#2C2C2E',
    borderWidth: 1,
  },
  tabText: {
    color: '#8E8E93',
    fontWeight: '600',
    fontSize: 14,
  },
  activeTabText: {
    color: '#BFFF00',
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
  card_consensus: {
    borderLeftWidth: 4,
    borderLeftColor: '#BFFF00',
  },
  card_contradiction: {
    borderLeftWidth: 4,
    borderLeftColor: '#FF453A',
  },
  card_skill_gap: {
    borderLeftWidth: 4,
    borderLeftColor: '#0A84FF',
  },
  cardHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  cardTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#F1F1F3',
    marginLeft: 8,
    flex: 1,
  },
  cardDescription: {
    color: '#8E8E93',
    fontSize: 14,
    lineHeight: 20,
    marginBottom: 12,
  },
  sourcesText: {
    fontSize: 11,
    color: '#8E8E93',
    fontStyle: 'italic',
  },
  badge: {
    paddingVertical: 2,
    paddingHorizontal: 6,
    borderRadius: 4,
  },
  badgeConsensus: {
    backgroundColor: 'rgba(191, 255, 0, 0.1)',
  },
  badgeTextConsensus: {
    color: '#BFFF00',
    fontSize: 10,
    fontWeight: '700',
  },
  badgeContradiction: {
    backgroundColor: 'rgba(255, 69, 58, 0.1)',
  },
  badgeTextContradiction: {
    color: '#FF453A',
    fontSize: 10,
    fontWeight: '700',
  },
  badgeGap: {
    backgroundColor: 'rgba(10, 132, 255, 0.1)',
  },
  badgeTextGap: {
    color: '#0A84FF',
    fontSize: 10,
    fontWeight: '700',
  },
  badgeTrend: {
    backgroundColor: 'rgba(255, 214, 10, 0.1)',
  },
  badgeTextTrend: {
    color: '#FFD60A',
    fontSize: 10,
    fontWeight: '700',
  },
  actionRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: '#161618',
    borderColor: '#2C2C2E',
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
  },
  actionCheckContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  actionText: {
    color: '#F1F1F3',
    fontSize: 15,
    marginLeft: 12,
    flex: 1,
  },
  actionCompletedText: {
    color: '#8E8E93',
    textDecorationLine: 'line-through',
  },
  dueDateText: {
    color: '#8E8E93',
    fontSize: 12,
  },
  filtersWrapper: {
    marginBottom: 16,
  },
  filtersScroll: {
    paddingRight: 20,
  },
  filterTag: {
    backgroundColor: '#161618',
    borderColor: '#2C2C2E',
    borderWidth: 1,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: 14,
    marginRight: 8,
  },
  activeFilterTag: {
    backgroundColor: '#BFFF00',
    borderColor: '#BFFF00',
  },
  filterTagText: {
    color: '#8E8E93',
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'capitalize',
  },
  activeFilterTagText: {
    color: '#0D0D0E',
  },
  insightCard: {
    backgroundColor: '#161618',
    borderColor: '#2C2C2E',
    borderWidth: 1,
    borderRadius: 8,
    padding: 16,
    marginBottom: 12,
  },
  insightHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  insightCategory: {
    color: '#8E8E93',
    fontSize: 11,
    fontWeight: '600',
    textTransform: 'uppercase',
    marginLeft: 6,
    letterSpacing: 0.5,
  },
  insightContent: {
    color: '#F1F1F3',
    fontSize: 14,
    lineHeight: 20,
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
    fontSize: 15,
    fontWeight: '600',
  },
  emptySubText: {
    color: '#8E8E93',
    fontSize: 13,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 18,
  },
});
