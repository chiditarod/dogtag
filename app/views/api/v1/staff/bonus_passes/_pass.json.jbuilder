person = ->(user) { { id: user.id, name: [user.first_name, user.last_name].compact_blank.join(" ").presence || user.email } if user }

json.id pass.id
json.state pass.state
json.note pass.note
json.granted_by person.call(pass.granted_by)
json.created_at pass.created_at
json.team(pass.team && { id: pass.team.id, name: pass.team.name })
json.extract! pass, :reserved_at, :used_at, :revoked_at
json.revoked_by person.call(pass.revoked_by)
