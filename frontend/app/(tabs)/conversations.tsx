import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View, FlatList, TextInput, TouchableOpacity, Alert, ActivityIndicator } from 'react-native';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import axios from 'axios';
import { useRouter } from 'expo-router';
import { Audio } from 'expo-av';
import { Mic, Square, Play, AlertCircle, FileText, Calendar, Plus, X } from 'lucide-react-native';

interface Conversation {
  id: string;
  title: string;
  interviewee_name: string;
  interviewee_role?: string;
  interviewee_company?: string;
  date: string;
  status: string;
}

export default function ConversationsScreen() {
  const queryClient = useQueryClient();
  const router = useRouter();

  // Local state for recording drawer
  const [showDrawer, setShowDrawer] = useState(false);
  const [title, setTitle] = useState('');
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [company, setCompany] = useState('');
  
  // Recording state
  const [recording, setRecording] = useState<Audio.Recording | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const [recordDuration, setRecordDuration] = useState(0);
  const [recordUri, setRecordUri] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState(false);

  // Poll for conversation list updates (so users see background processing change statuses in real time)
  const { data: conversations, isLoading } = useQuery<Conversation[]>({
    queryKey: ['conversations'],
    queryFn: async () => {
      const response = await axios.get('/api/conversations');
      return response.data;
    },
    refetchInterval: 3000, // Refresh every 3 seconds to update statuses
  });

  // Track recording duration
  useEffect(() => {
    let interval: any;
    if (isRecording) {
      interval = setInterval(() => {
        setRecordDuration((prev) => prev + 1);
      }, 1000);
    } else {
      setRecordDuration(0);
    }
    return () => clearInterval(interval);
  }, [isRecording]);

  const startRecording = async () => {
    try {
      const perm = await Audio.requestPermissionsAsync();
      if (perm.status !== 'granted') {
        Alert.alert('Permission Denied', 'Permission to access microphone is required.');
        return;
      }

      await Audio.setAudioModeAsync({
        allowsRecordingIOS: true,
        playsInSilentModeIOS: true,
      });

      const { recording } = await Audio.Recording.createAsync(
        Audio.RecordingOptionsPresets.HIGH_QUALITY
      );
      setRecording(recording);
      setIsRecording(true);
      setRecordUri(null);
    } catch (err) {
      Alert.alert('Error', 'Failed to start recording.');
      console.error(err);
    }
  };

  const stopRecording = async () => {
    if (!recording) return;
    try {
      setIsRecording(false);
      await recording.stopAndUnloadAsync();
      const uri = recording.getURI();
      setRecordUri(uri);
      setRecording(null);
    } catch (err) {
      Alert.alert('Error', 'Failed to stop recording.');
      console.error(err);
    }
  };

  const handleUpload = async () => {
    if (!recordUri) {
      Alert.alert('Error', 'No recording found.');
      return;
    }
    if (!title || !name) {
      Alert.alert('Validation Error', 'Conversation Title and Interviewee Name are required.');
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('title', title);
      formData.append('interviewee_name', name);
      if (role) formData.append('interviewee_role', role);
      if (company) formData.append('interviewee_company', company);
      
      // Append local file
      const filename = recordUri.split('/').pop() || 'recording.m4a';
      formData.append('file', {
        uri: recordUri,
        name: filename,
        type: 'audio/m4a',
      } as any);

      await axios.post('/api/conversations/upload', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });

      // Reset
      setTitle('');
      setName('');
      setRole('');
      setCompany('');
      setRecordUri(null);
      setShowDrawer(false);
      
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      Alert.alert('Success', 'Recording uploaded. Processing started in the background.');
    } catch (err) {
      Alert.alert('Upload Failed', 'Failed to upload audio file.');
      console.error(err);
    } finally {
      setIsUploading(false);
    }
  };

  const formatDuration = (sec: number) => {
    const minutes = Math.floor(sec / 60);
    const seconds = sec % 60;
    return `${minutes.toString().padStart(2, '0')}:${seconds.toString().padStart(2, '0')}`;
  };

  const renderStatusBadge = (status: string) => {
    switch (status) {
      case 'completed':
        return <View style={[styles.badge, styles.badgeCompleted]}><Text style={styles.badgeTextCompleted}>Completed</Text></View>;
      case 'transcribing':
        return <View style={[styles.badge, styles.badgeTranscribing]}><ActivityIndicator size="small" color="#BFFF00" style={{marginRight: 4}} /><Text style={styles.badgeTextTranscribing}>Transcribing</Text></View>;
      case 'analyzing':
        return <View style={[styles.badge, styles.badgeAnalyzing]}><ActivityIndicator size="small" color="#BFFF00" style={{marginRight: 4}} /><Text style={styles.badgeTextAnalyzing}>Analyzing</Text></View>;
      case 'failed':
        return <View style={[styles.badge, styles.badgeFailed]}><AlertCircle color="#FF453A" size={12} style={{marginRight: 4}} /><Text style={styles.badgeTextFailed}>Failed</Text></View>;
      default:
        return <View style={[styles.badge, styles.badgePending]}><Text style={styles.badgeTextPending}>Queued</Text></View>;
    }
  };

  const renderConvoCard = ({ item }: { item: Conversation }) => (
    <TouchableOpacity
      style={styles.card}
      onPress={() => {
        if (item.status === 'completed') {
          router.push(`/conversation/${item.id}`);
        } else {
          Alert.alert('Processing', 'This conversation is currently being processed. Please wait.');
        }
      }}
    >
      <View style={styles.cardHeader}>
        <Text style={styles.cardTitle}>{item.title}</Text>
        {renderStatusBadge(item.status)}
      </View>
      
      <View style={styles.cardBody}>
        <Text style={styles.cardDetail}>
          Talked with <Text style={styles.boldText}>{item.interviewee_name}</Text>
          {item.interviewee_role ? ` (${item.interviewee_role})` : ''}
          {item.interviewee_company ? ` at ${item.interviewee_company}` : ''}
        </Text>
        <View style={styles.cardFooter}>
          <Calendar color="#8E8E93" size={14} style={{marginRight: 6}} />
          <Text style={styles.dateText}>{new Date(item.date).toLocaleDateString()}</Text>
        </View>
      </View>
    </TouchableOpacity>
  );

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.headerTitle}>Interviews</Text>
        <TouchableOpacity style={styles.addBtn} onPress={() => setShowDrawer(true)}>
          <Plus color="#0D0D0E" size={20} />
          <Text style={styles.addBtnText}>Record</Text>
        </TouchableOpacity>
      </View>

      {/* Recording Drawer Overlays */}
      {showDrawer && (
        <View style={styles.drawer}>
          <View style={styles.drawerHeader}>
            <Text style={styles.drawerTitle}>Record Interview</Text>
            <TouchableOpacity onPress={() => setShowDrawer(false)}>
              <X color="#8E8E93" size={20} />
            </TouchableOpacity>
          </View>

          <View style={styles.drawerBody}>
            <TextInput
              style={styles.input}
              placeholder="Conversation Title (e.g. Stripe Technical Chat)"
              placeholderTextColor="#8E8E93"
              value={title}
              onChangeText={setTitle}
            />
            <TextInput
              style={styles.input}
              placeholder="Interviewee Name"
              placeholderTextColor="#8E8E93"
              value={name}
              onChangeText={setName}
            />
            <TextInput
              style={styles.input}
              placeholder="Role / Title"
              placeholderTextColor="#8E8E93"
              value={role}
              onChangeText={setRole}
            />
            <TextInput
              style={styles.input}
              placeholder="Company"
              placeholderTextColor="#8E8E93"
              value={company}
              onChangeText={setCompany}
            />

            {/* Recorder Interface */}
            <View style={styles.recorderInterface}>
              {isRecording ? (
                <View style={styles.recordingState}>
                  <View style={styles.pulseDot} />
                  <Text style={styles.timerText}>{formatDuration(recordDuration)}</Text>
                  <TouchableOpacity style={styles.stopButton} onPress={stopRecording}>
                    <Square color="#0D0D0E" fill="#0D0D0E" size={24} />
                  </TouchableOpacity>
                </View>
              ) : recordUri ? (
                <View style={styles.readyUploadState}>
                  <Text style={styles.successRecordText}>Recording Finished</Text>
                  <TouchableOpacity 
                    style={styles.uploadButton} 
                    onPress={handleUpload}
                    disabled={isUploading}
                  >
                    {isUploading ? (
                      <ActivityIndicator color="#0D0D0E" />
                    ) : (
                      <Text style={styles.uploadBtnText}>Upload & Analyze</Text>
                    )}
                  </TouchableOpacity>
                  <TouchableOpacity style={styles.reRecordBtn} onPress={() => setRecordUri(null)}>
                    <Text style={styles.reRecordText}>Discard and Re-record</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <View style={styles.idleState}>
                  <TouchableOpacity style={styles.recordButton} onPress={startRecording}>
                    <Mic color="#0D0D0E" size={28} />
                  </TouchableOpacity>
                  <Text style={styles.recordInstruction}>Tap to start recording</Text>
                </View>
              )}
            </View>
          </View>
        </View>
      )}

      {isLoading ? (
        <View style={styles.loadingContainer}>
          <ActivityIndicator color="#BFFF00" size="large" />
        </View>
      ) : (
        <FlatList
          data={conversations}
          renderItem={renderConvoCard}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContainer}
          ListEmptyComponent={
            <View style={styles.emptyContainer}>
              <Text style={styles.emptyText}>No conversations recorded yet. Tap "Record" to record or upload your first interview.</Text>
            </View>
          }
        />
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
  addBtn: {
    backgroundColor: '#BFFF00',
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    borderRadius: 6,
  },
  addBtnText: {
    color: '#0D0D0E',
    fontWeight: '700',
    fontSize: 14,
    marginLeft: 6,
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
    alignItems: 'center',
    marginBottom: 8,
  },
  cardTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#F1F1F3',
    flex: 1,
  },
  cardBody: {
    marginTop: 4,
  },
  cardDetail: {
    color: '#8E8E93',
    fontSize: 14,
    marginBottom: 10,
  },
  boldText: {
    color: '#F1F1F3',
    fontWeight: '600',
  },
  cardFooter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  dateText: {
    color: '#8E8E93',
    fontSize: 12,
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 4,
    paddingHorizontal: 8,
    borderRadius: 4,
  },
  badgeCompleted: {
    backgroundColor: 'rgba(191, 255, 0, 0.1)',
  },
  badgeTextCompleted: {
    color: '#BFFF00',
    fontSize: 11,
    fontWeight: '600',
  },
  badgeTranscribing: {
    backgroundColor: 'rgba(255, 214, 10, 0.1)',
  },
  badgeTextTranscribing: {
    color: '#FFD60A',
    fontSize: 11,
    fontWeight: '600',
  },
  badgeAnalyzing: {
    backgroundColor: 'rgba(10, 132, 255, 0.1)',
  },
  badgeTextAnalyzing: {
    color: '#0A84FF',
    fontSize: 11,
    fontWeight: '600',
  },
  badgeFailed: {
    backgroundColor: 'rgba(255, 69, 58, 0.1)',
  },
  badgeTextFailed: {
    color: '#FF453A',
    fontSize: 11,
    fontWeight: '600',
  },
  badgePending: {
    backgroundColor: 'rgba(142, 142, 147, 0.1)',
  },
  badgeTextPending: {
    color: '#8E8E93',
    fontSize: 11,
    fontWeight: '600',
  },
  drawer: {
    backgroundColor: '#161618',
    borderColor: '#2C2C2E',
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
  },
  drawerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  drawerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: '#F1F1F3',
  },
  drawerBody: {},
  input: {
    backgroundColor: '#0D0D0E',
    borderColor: '#2C2C2E',
    borderWidth: 1,
    borderRadius: 6,
    padding: 12,
    color: '#F1F1F3',
    marginBottom: 12,
  },
  recorderInterface: {
    alignItems: 'center',
    paddingVertical: 20,
    borderTopColor: '#2C2C2E',
    borderTopWidth: 1,
    marginTop: 8,
  },
  idleState: {
    alignItems: 'center',
  },
  recordButton: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#BFFF00',
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#BFFF00',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.4,
    shadowRadius: 10,
    elevation: 5,
  },
  recordInstruction: {
    color: '#8E8E93',
    marginTop: 12,
    fontSize: 14,
  },
  recordingState: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    width: '100%',
  },
  pulseDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
    backgroundColor: '#FF453A',
  },
  timerText: {
    color: '#F1F1F3',
    fontSize: 24,
    fontWeight: '700',
  },
  stopButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: '#FF453A',
    justifyContent: 'center',
    alignItems: 'center',
  },
  readyUploadState: {
    alignItems: 'center',
    width: '100%',
  },
  successRecordText: {
    color: '#BFFF00',
    fontSize: 16,
    fontWeight: '700',
    marginBottom: 16,
  },
  uploadButton: {
    backgroundColor: '#BFFF00',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 8,
    alignItems: 'center',
    width: '80%',
  },
  uploadBtnText: {
    color: '#0D0D0E',
    fontWeight: '700',
    fontSize: 15,
  },
  reRecordBtn: {
    marginTop: 12,
  },
  reRecordText: {
    color: '#FF453A',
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
